import { db } from "./firebase-config.js";
import { guard, logout, tabs, ymd, MEALS, PRICE, cap, esc } from "./auth.js";
import {
  collection, doc, setDoc, deleteDoc, updateDoc, onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const msg = (id, t, ok) => { $(id).textContent = t; $(id).className = "msg" + (ok ? " ok" : ""); };
const S = { users: [], meals: [], served: [], leaves: [], holidays: [], waste: [], disputes: [] };
const today = ymd(0);
const show = tabs(); show("over");
$("logout").onclick = logout;

const students = () => S.users.filter((u) => u.role === "student");
const onLeave = (uid, d) => S.leaves.some((l) => l.uid === uid && l.type === "leave" && l.status === "approved" && l.from <= d && d <= l.to);
const confirmed = (d, m) => S.meals.filter((x) => x.date === d && x[m] === true && !onLeave(x.uid, d)).length;
const servedN = (d, m) => S.served.filter((x) => x.date === d && x.meal === m).length;
const sumW = (d, k) => S.waste.filter((w) => w.date === d).reduce((a, w) => a + (+w[k] || 0), 0);

// ---- 3. Food quantity prediction: confirmed x historical show-up factor + 5% buffer ----
function predict(d, m) {
  const r = [];
  for (let i = 1; i <= 7; i++) {
    const dd = ymd(-i), c = S.meals.filter((x) => x.date === dd && x[m] === true).length;
    if (c > 0) r.push(servedN(dd, m) / c);
  }
  let f = r.length ? r.reduce((a, b) => a + b, 0) / r.length : 1;
  f = Math.min(1.5, Math.max(0.5, f));
  const c = confirmed(d, m);
  return { c, f, p: Math.ceil(c * f * 1.05) };
}

const charts = {};
const chart = (id, cfg) => {
  if (typeof Chart === "undefined") return;
  Chart.defaults.color = getComputedStyle(document.body).color;
  cfg.options = { responsive: true, maintainAspectRatio: false };
  if (charts[id]) { charts[id].data = cfg.data; charts[id].update(); }
  else charts[id] = new Chart($(id), cfg);
};

// ---- 10. Overview ----
function renderOver() {
  const stats = [
    ["Students", students().length],
    ["Booked today", MEALS.reduce((a, m) => a + confirmed(today, m), 0)],
    ["Collected today", S.served.filter((x) => x.date === today).length],
    ["Pending requests", S.leaves.filter((l) => l.status === "pending").length],
    ["Open disputes", S.disputes.filter((d) => d.status === "open").length]
  ];
  $("stats").innerHTML = stats.map(([k, v]) => `<div><b>${v}</b><span class="meta">${k}</span></div>`).join("");
  chart("c1", { type: "bar", data: { labels: MEALS.map(cap), datasets: [
    { label: "Booked", data: MEALS.map((m) => confirmed(today, m)), backgroundColor: "#e0a100" },
    { label: "Collected", data: MEALS.map((m) => servedN(today, m)), backgroundColor: "#2f6b4f" }] } });
  const days = [...Array(7)].map((_, i) => ymd(i - 6));
  chart("c2", { type: "line", data: { labels: days.map((d) => d.slice(5)), datasets: [
    { label: "Prepared", data: days.map((d) => sumW(d, "prepared")), borderColor: "#e0a100" },
    { label: "Leftover", data: days.map((d) => sumW(d, "leftover")), borderColor: "#b3392b" }] } });
}

// ---- 2. QR verification ----
async function verify(raw) {
  const code = String(raw).trim(), m = $("vMeal").value, u = students().find((x) => x.code === code);
  if (!u) return msg("vMsg", "No student with that code.");
  const id = `${today}_${m}_${u.id}`;
  if (S.served.some((x) => x.id === id)) return msg("vMsg", `${u.name} already collected ${m}.`);
  const booked = S.meals.some((x) => x.date === today && x.uid === u.id && x[m] === true);
  try {
    await setDoc(doc(db, "served", id), { uid: u.id, name: u.name, date: today, meal: m, price: PRICE[m], at: serverTimestamp() });
    msg("vMsg", `✔ ${u.name}: ${cap(m)} recorded (${booked ? "booked" : "walk-in"}).`, 1);
  } catch (e) { msg("vMsg", "Couldn't save: " + e.code); }
}
$("vBtn").onclick = () => { verify($("vCode").value); $("vCode").value = ""; };
let sc, last = "", lt = 0;
$("scan").onclick = async () => {
  if (sc) return;
  sc = new Html5Qrcode("reader");
  try {
    await sc.start({ facingMode: "environment" }, { fps: 10, qrbox: 200 }, (t) => {
      if (t === last && Date.now() - lt < 4000) return;
      last = t; lt = Date.now(); verify(t);
    });
  } catch (e) { msg("vMsg", "Camera unavailable. Type the code instead."); sc = null; }
};
$("stop").onclick = async () => { if (sc) { await sc.stop(); sc = null; } };
function renderVerify() {
  $("vList").innerHTML = S.served.filter((x) => x.date === today).reverse()
    .map((x) => `<div class="row"><b>${esc(x.name)}</b><span>${cap(x.meal)}</span></div>`).join("") || "No meals collected yet today.";
}

// ---- 3 & 4. Kitchen: prediction and waste ----
function renderKitchen() {
  const d = ymd(+$("kDay").value);
  $("kitchen").innerHTML = MEALS.map((m) => {
    const p = predict(d, m);
    return `<div class="row"><div><b>${cap(m)}</b><div class="meta">${p.c} booked × ${p.f.toFixed(2)} show-up factor + 5% buffer</div></div><span class="pill">Cook ${p.p}</span></div>`;
  }).join("");
  $("wList").innerHTML = [...S.waste].sort((a, b) => (b.date + b.meal).localeCompare(a.date + a.meal)).slice(0, 10)
    .map((w) => `<div class="row"><div><b>${w.date} · ${cap(w.meal)}</b><div class="meta">Prepared ${w.prepared}, served ${w.served}, leftover ${w.leftover}</div></div>
    <span class="pill">${w.prepared ? Math.round((w.leftover / w.prepared) * 100) : 0}% waste</span></div>`).join("") || "No records yet.";
}
$("kDay").onchange = renderKitchen;
$("wSave").onclick = async () => {
  const m = $("wMeal").value;
  if (!$("wPrep").value || !$("wLeft").value) return msg("wMsg", "Enter prepared and leftover quantity.");
  try {
    await setDoc(doc(db, "waste", `${today}_${m}`), {
      date: today, meal: m, prepared: +$("wPrep").value,
      served: $("wServed").value ? +$("wServed").value : servedN(today, m), leftover: +$("wLeft").value
    });
    msg("wMsg", "Saved.", 1);
  } catch (e) { msg("wMsg", "Couldn't save: " + e.code); }
};

// ---- 6 & 8. Requests ----
function renderReq() {
  const rs = [...S.leaves].sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || b.from.localeCompare(a.from));
  $("reqList").innerHTML = rs.map((l) => `<div class="row" data-id="${l.id}"><div><b>${esc(l.name)}</b>
    <span class="meta">${l.type === "leave" ? l.from + " → " + l.to : "Cancel " + l.meal + " · " + l.from}</span>
    <div class="meta">${esc(l.reason)}</div></div>
    ${l.status === "pending" ? `<div><button class="sm" data-a="approved">Approve</button><button class="ghost sm" data-a="rejected">Reject</button></div>`
      : `<span class="pill ${l.status}">${l.status}</span>`}</div>`).join("") || "No requests.";
}
$("reqList").onclick = async (e) => {
  const b = e.target.closest("button[data-a]"); if (!b) return;
  const id = b.closest(".row").dataset.id, l = S.leaves.find((x) => x.id === id);
  await updateDoc(doc(db, "leaves", id), { status: b.dataset.a });
  if (b.dataset.a === "approved" && l.type === "emergency")
    await setDoc(doc(db, "meals", `${l.from}_${l.uid}`), { uid: l.uid, name: l.name, date: l.from, [l.meal]: false }, { merge: true });
};

// ---- 7. Holidays ----
function renderHol() {
  $("hList").innerHTML = [...S.holidays].sort((a, b) => a.id.localeCompare(b.id))
    .map((h) => `<div class="row"><div><b>${esc(h.title)}</b> <span class="meta">${h.id}</span></div><button class="ghost sm" data-id="${h.id}">Delete</button></div>`).join("") || "No holidays added.";
}
$("hAdd").onclick = async () => {
  if (!$("hDate").value || !$("hTitle").value.trim()) return;
  await setDoc(doc(db, "holidays", $("hDate").value), { title: $("hTitle").value.trim() });
  $("hTitle").value = "";
};
$("hList").onclick = (e) => { const b = e.target.closest("button[data-id]"); if (b) deleteDoc(doc(db, "holidays", b.dataset.id)); };

// ---- 5. Billing ----
function renderBill() {
  const mo = $("bMonth").value;
  $("bList").innerHTML = students().map((u) => {
    const r = S.served.filter((x) => x.uid === u.id && x.date.startsWith(mo));
    const n = MEALS.map((m) => r.filter((x) => x.meal === m).length);
    return `<div class="row"><div><b>${esc(u.name)}</b><div class="meta">B ${n[0]} · L ${n[1]} · D ${n[2]}</div></div><span class="pill">₹${r.reduce((a, x) => a + x.price, 0)}</span></div>`;
  }).join("") || "No students yet.";
}
$("bMonth").onchange = renderBill;

// ---- 9. Disputes ----
function renderDisp() {
  $("dList").innerHTML = [...S.disputes].sort((a, b) => (a.status === "open" ? 0 : 1) - (b.status === "open" ? 0 : 1)).map((d) =>
    `<div class="card disp" data-id="${d.id}"><b>${esc(d.name)}</b> <span class="meta">${d.date} · ${cap(d.meal)}</span><p>${esc(d.message)}</p>` +
    (d.status === "open"
      ? `<select class="act"><option value="none">No change</option><option value="add">Add meal record</option><option value="remove">Remove meal record</option></select>
         <input class="note" placeholder="Reply to student" style="margin-top:8px"><button class="res">Resolve</button>`
      : `<div class="meta">Resolved: ${esc(d.response)}</div>`) + `</div>`).join("") || `<div class="card meta">No disputes.</div>`;
}
$("dList").onclick = async (e) => {
  if (!e.target.classList.contains("res")) return;
  const c = e.target.closest(".disp"), d = S.disputes.find((x) => x.id === c.dataset.id);
  const a = c.querySelector(".act").value, id = `${d.date}_${d.meal}_${d.uid}`;
  if (a === "add") await setDoc(doc(db, "served", id), { uid: d.uid, name: d.name, date: d.date, meal: d.meal, price: PRICE[d.meal], at: serverTimestamp(), corrected: true });
  if (a === "remove") await deleteDoc(doc(db, "served", id));
  await updateDoc(doc(db, "disputes", d.id), { status: "resolved", response: c.querySelector(".note").value.trim() || "Reviewed" });
};

// ---- Render everything; one broken section won't stop the others ----
const render = () => {
  [renderOver, renderVerify, renderKitchen, renderReq, renderHol, renderBill, renderDisp]
    .forEach((fn) => { try { fn(); } catch (e) { console.error(fn.name, e); } });
};

guard("manager", () => {
  const h = new Date().getHours(), nm = h < 10 ? "breakfast" : h < 16 ? "lunch" : "dinner";
  $("vMeal").value = nm; $("wMeal").value = nm; $("bMonth").value = today.slice(0, 7);
  ["users", "meals", "served", "leaves", "holidays", "waste", "disputes"].forEach((c) =>
    onSnapshot(collection(db, c),
      (s) => { S[c] = s.docs.map((d) => ({ id: d.id, ...d.data() })); render(); },
      (err) => {
        $("stats").innerHTML = `<div class="card" style="grid-column:1/-1">Can't load "${c}": ${err.code}</div>`;
        console.error(c, err);
      }));
});