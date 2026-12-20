import { auth, db } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const MANAGER_CODE = "MESS2026"; // change this

// Shared settings and helpers
export const MEALS = ["breakfast", "lunch", "dinner"];
export const PRICE = { breakfast: 30, lunch: 60, dinner: 50 }; // Rs per meal
export const CUT = { breakfast: "06:00", lunch: "11:00", dinner: "18:00" }; // booking cutoff
export const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const ymd = (off = 0) => {
  const d = new Date(); d.setDate(d.getDate() + off);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
};
export function tabs() {
  const bs = [...document.querySelectorAll("#tabs button")];
  const show = (t) => {
    bs.forEach((b) => b.classList.toggle("on", b.dataset.t === t));
    document.querySelectorAll("[id^=t-]").forEach((s) => s.classList.toggle("hide", s.id !== "t-" + t));
  };
  bs.forEach((b) => (b.onclick = () => show(b.dataset.t)));
  return show;
}

export async function getRole(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
}
export function guard(role, onReady) {
  onAuthStateChanged(auth, async (user) => {
    if (!user) return (location.href = "index.html");
    const profile = await getRole(user.uid);
    if (!profile || profile.role !== role) return (location.href = "index.html");
    onReady(user, profile);
  });
}
export const logout = () => signOut(auth).then(() => (location.href = "index.html"));

// ---- Login page logic (only on index.html) ----
const submit = document.getElementById("submit");
if (submit) {
  const $ = (id) => document.getElementById(id);
  let mode = "login";
  const msg = (t, ok) => { $("msg").textContent = t; $("msg").className = "msg" + (ok ? " ok" : ""); };
  const setMode = (m) => {
    mode = m;
    const s = m === "signup";
    $("tabLogin").classList.toggle("on", !s);
    $("tabSignup").classList.toggle("on", s);
    ["name", "nameLabel", "signupOnly"].forEach((id) => $(id).classList.toggle("hide", !s));
    submit.textContent = s ? "Create account" : "Log in";
    msg("");
  };
  $("tabLogin").onclick = () => setMode("login");
  $("tabSignup").onclick = () => setMode("signup");
  $("role").onchange = () => $("codeBox").classList.toggle("hide", $("role").value !== "manager");
  const go = (role) => (location.href = role === "manager" ? "manager.html" : "student.html");

  submit.onclick = async () => {
    const email = $("email").value.trim(), pass = $("password").value;
    if (!email || !pass) return msg("Enter your email and password.");
    submit.disabled = true;
    try {
      if (mode === "signup") {
        const name = $("name").value.trim(), role = $("role").value;
        if (!name) throw new Error("Enter your full name.");
        if (!email.toLowerCase().endsWith("@gmail.com")) throw new Error("Use a Gmail address (name@gmail.com).");
        if (role === "manager" && $("code").value !== MANAGER_CODE) throw new Error("Wrong manager code.");
        const cred = await createUserWithEmailAndPassword(auth, email, pass);
        // 6-digit code = what the student's QR contains
        const code = String(Math.floor(100000 + Math.random() * 900000));
        await setDoc(doc(db, "users", cred.user.uid), { name, email, role, code });
        go(role);
      } else {
        const cred = await signInWithEmailAndPassword(auth, email, pass);
        const p = await getRole(cred.user.uid);
        if (!p) throw new Error("No profile found for this account.");
        go(p.role);
      }
    } catch (e) { msg(e.message.replace("Firebase: ", "")); }
    finally { submit.disabled = false; }
  };
}