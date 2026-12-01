import { initializeApp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-app.js";

const firebaseConfig = {
  apiKey: "AIzaSyDK6OkdNaHwewPBGKtOZX8ZfKUG1xNfGsk",
  authDomain: "expense-tracker-e6a8d.firebaseapp.com",
  projectId: "expense-tracker-e6a8d",
  storageBucket: "expense-tracker-e6a8d.firebasestorage.app",
  messagingSenderId: "873695727414",
  appId: "1:873695727414:web:8524da457a7fa301f36d97"
};


const app = initializeApp(firebaseConfig);

export { app };