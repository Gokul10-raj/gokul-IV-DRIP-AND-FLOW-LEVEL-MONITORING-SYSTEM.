import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyAiBDKaHkiYghHJlZg3jaRLHabG4oTkEn8",
  authDomain: "smart-iv-monitor-5e6f2.firebaseapp.com",
  databaseURL: "https://smart-iv-monitor-5e6f2-default-rtdb.firebaseio.com/",
  projectId: "smart-iv-monitor-5e6f2",
  storageBucket: "smart-iv-monitor-5e6f2.firebasestorage.app",
  messagingSenderId: "994672390619",
  appId: "1:994672390619:web:7370ba80496b41a26a77fe",
  measurementId: "G-J5W7W792Y5"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const database = getDatabase(app);