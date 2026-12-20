import { db } from "./firebase-config.js";
import { guard, logout, tabs, ymd, MEALS, CUT, cap, esc } from "./auth.js";
import {
  collection, doc, setDoc, addDoc, query, where, onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const msg = (id, t, ok) => { $(id).textContent = t; $(id).className = "msg" + (ok ? " ok" : ""); };
const S = { meals: {}, served: [], leaves: [], holidays: [], issues: [] };
let U, P, day = ymd(0);
const show = tabs(); show("book");
$("logout").onclick = logout;

const onLeave = (d) => S.leaves.find((l) => l.type === "leave" && l.status === "approved" && l.from <= d && d <= l.to);
const closed = (d, m) => new Date() >= new Date(`${d}T${CUT[m]}:00`);

// ---- 1. One-tap meal confirmation ----
function renderBook() {
  const isToday = day === ymd(0);
  $("dayLabel").textContent = isToday ? "Today" : "Tomorrow";
  $("dToday").classList.toggle("on", isToday);
  $("dTom").classList.toggle("on", !isToday);
  const hol = S.holidays.find((h) => h.id === day), lv = onLeave(day), rec = S.meals[day] || {};
  $("note").textContent = hol ? `Holiday: ${hol.title}` : lv ? "You are on approved leave. Meals are paused and not billed." : "Change a meal before its cutoff time.";
  $("meals").innerHTML = MEALS.map((m) => {
    const off = !!lv || closed(day, m);
    return `<div class="row"><div><b>${cap(m)}</b><div class="meta">${closed(day, m) && !lv ? "Cutoff passed (" + CUT[m] + ")" : "Cutoff " + CUT[m]}</div></div>
    <div class="yn"><button class="y ${rec[m] === true ? "on" : ""}" data-m="${m}" data-v="1" ${off ? "disabled" : ""}>Yes</button>
    <button class="n ${rec[m] === false ? "on" : ""}" data-m="${m}" data-v="0" ${off ? "disabled" : ""}>No</button></div></div>`;
  }).join("");
  $("hol").innerHTML = S.holidays.filter((h) => h.id >= ymd(0)).sort((a, b) => a.id.localeCompare(b.id))
    .map((h) => `<div class="row"><b>${esc(h.title)}</b><span>${h.id}</span></div>`).join("") || "No upcoming holidays.";
}
$("dToday").onclick = () => { day = ymd(0); renderBook(); };
$("dTom").onclick = () => { day = ymd(1); renderBook(); };
$("meals").onclick = async (e) => {
  const b = e.target.closest("button[data-m]"); if (!b) return;
  await setDoc(doc(db, "meals", `${day}_${U.uid}`),
    { uid: U.uid, name: P.name, date: day, [b.dataset.m]: b.dataset.v === "1" }, { merge: true });
};

// ---- 2. QR ----
function renderQR() {
  $("today").innerHTML = S.served.filter((s) => s.date === ymd(0))
    .map((s) => `<div class="row"><b>${cap(s.meal)}</b><span class="pill approved">Collected</span></div>`).join("") || "Nothing collected yet today.";
}

// ---- 6 & 8. Leave and emergency cancel ----
function renderLeaves() {
  $("lvList").innerHTML = [...S.leaves].sort((a, b) => b.from.localeCompare(a.from)).map((l) =>
    `<div class="row"><div><b>${l.type === "leave" ? l.from + " → " + l.to : "Cancel " + cap(l.meal) + " · " + l.from}</b>
    <div class="meta">${esc(l.reason)}</div></div><span class="pill ${l.status}">${l.status}</span></div>`).join("") || "None yet.";
}
$("lvSend").onclick = async () => {
  const f = $("from").value, t = $("to").value;
  if (!f || !t || t < f) return msg("lvMsg", "Pick valid From and To dates.");
  await addDoc(collection(db, "leaves"), { uid: U.uid, name: P.name, type: "leave", from: f, to: t, reason: $("reason").value.trim(), status: "pending", createdAt: serverTimestamp() });
  msg("lvMsg", "Leave request sent.", 1);
};
$("emSend").onclick = async () => {
  const m = $("emMeal").value;
  if (!closed(ymd(0), m)) return msg("emMsg", "Cutoff hasn't passed. Cancel it directly in the Meals tab.");
  await addDoc(collection(db, "leaves"), { uid: U.uid, name: P.name, type: "emergency", meal: m, from: ymd(0), to: ymd(0), reason: $("emReason").value.trim(), status: "pending", createdAt: serverTimestamp() });
  msg("emMsg", "Request sent to the manager.", 1);
};

// ---- 5. Bill ----
function renderBill() {
  const mo = $("month").value;
  const r = S.served.filter((s) => s.date.startsWith(mo)).sort((a, b) => a.date.localeCompare(b.date));
  $("total").textContent = `₹${r.reduce((a, s) => a + s.price, 0)} for ${r.length} meals`;
  $("billRows").innerHTML = r.map((s) => `<div class="row"><div><b>${cap(s.meal)}</b> <span class="meta">${s.date}</span></div>
    <div>₹${s.price}<button class="ghost sm" data-d="${s.date}" data-m="${s.meal}">Report</button></div></div>`).join("") || "No meals recorded this month.";
}
$("month").onchange = renderBill;
$("billRows").onclick = (e) => {
  const b = e.target.closest("button[data-d]"); if (!b) return;
  $("iDate").value = b.dataset.d; $("iMeal").value = b.dataset.m; show("issue");
};

// ---- 9. Disputes ----
function renderIssues() {
  $("iList").innerHTML = S.issues.map((d) => `<div class="row"><div><b>${d.date} · ${cap(d.meal)}</b>
    <div class="meta">${esc(d.message)}</div>${d.response ? `<div class="meta">Manager: ${esc(d.response)}</div>` : ""}</div>
    <span class="pill ${d.status}">${d.status}</span></div>`).join("") || "None yet.";
}
$("iSend").onclick = async () => {
  if (!$("iDate").value || !$("iMsg").value.trim()) return msg("iMsgOut", "Add the date and describe the problem.");
  await addDoc(collection(db, "disputes"), { uid: U.uid, name: P.name, date: $("iDate").value, meal: $("iMeal").value, message: $("iMsg").value.trim(), status: "open", createdAt: serverTimestamp() });
  $("iMsg").value = ""; msg("iMsgOut", "Dispute submitted.", 1);
};

guard("student", (user, profile) => {
  U = user; P = profile;
  $("hello").textContent = `Hi, ${profile.name.split(" ")[0]}`;
  $("month").value = ymd(0).slice(0, 7);
  $("code").textContent = profile.code;
  new QRCode($("qr"), { text: profile.code, width: 180, height: 180 });
  const mine = (c) => query(collection(db, c), where("uid", "==", U.uid));
  const list = (s) => s.docs.map((d) => ({ id: d.id, ...d.data() }));
  onSnapshot(mine("meals"), (s) => { S.meals = {}; s.docs.forEach((d) => (S.meals[d.data().date] = d.data())); renderBook(); });
  onSnapshot(mine("served"), (s) => { S.served = list(s); renderBill(); renderQR(); });
  onSnapshot(mine("leaves"), (s) => { S.leaves = list(s); renderBook(); renderLeaves(); });
  onSnapshot(mine("disputes"), (s) => { S.issues = list(s); renderIssues(); });
  onSnapshot(collection(db, "holidays"), (s) => { S.holidays = list(s); renderBook(); });
});