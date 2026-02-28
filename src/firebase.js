import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyCzXjAqKj3k-eq1fdQtAfEYByDBHOEXp_k",
  authDomain: "prokashpublicationbd.firebaseapp.com",
  projectId: "prokashpublicationbd",
  storageBucket: "prokashpublicationbd.firebasestorage.app",
  messagingSenderId: "275974271009",
  appId: "1:275974271009:web:6fc6ac110fe187ad4cf360"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);