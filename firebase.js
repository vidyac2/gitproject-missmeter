import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";



// For Firebase JS SDK v7.20.0 and later, measurementId is optional

const firebaseConfig = {
  apiKey: "AIzaSyABGnRrycqNiPQx5juWlMX8J9D-VGAOMOI",
  authDomain: "mess-meter-d85e1.firebaseapp.com",
  projectId: "mess-meter-d85e1",
  storageBucket: "mess-meter-d85e1.firebasestorage.app",
  messagingSenderId: "156931153040",
  appId: "1:156931153040:web:90d4cf7275de6631900c15",
  measurementId: "G-9Z76ST9584"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);