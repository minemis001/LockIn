import { BrowserProvider } from "ethers";
import { SEPOLIA_CHAIN_ID, API_URL } from "./config.js";

// Hash dihitung di backend (aturan format ada di komentar backend/server.js).
let token = sessionStorage.getItem("token"), me = JSON.parse(sessionStorage.getItem("me") || "null");
let users = [], records = [], logs = [];
const $ = id => document.getElementById(id);
const nama = id => (id === me?.id ? me : users.find(u => u.id === id))?.nama || "#" + id;
const rp = n => "Rp " + Number(n).toLocaleString("id-ID");
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path, { method = "GET", body } = {}) {
  const r = await fetch(API_URL + path, { method, headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && token) keluar(); throw new Error(j.error || "Permintaan gagal"); }
  return j;
}
function notif(teks, err = false) { const n = $("notif"); n.hidden = !teks; n.textContent = teks; n.className = "notif" + (err ? " err" : ""); }
const jalan = (fn, tunggu) => async (...a) => { try { if (tunggu) notif(tunggu); await fn(...a); if (tunggu) notif(""); } catch (e) { notif(e.message, true); } };

async function muat() {
  [users, records, logs] = await Promise.all([api("/api/users"), api("/api/records"), api("/api/logs")]);
  render();
}
function render() {
  document.body.classList.toggle("terkunci", !me);
  $("formLogin").hidden = !!me; $("infoUser").hidden = !me;
  if (!me) return;
  $("namaUser").textContent = `Masuk sebagai ${me.nama} (${me.role})`;
  $("selPihak").innerHTML = users.map(u => `<option value="${u.id}">${esc(u.nama)}</option>`).join("");
  $("daftar").innerHTML = records.length ? records.map(kartu).join("") : "<small>Belum ada catatan. Buat satu di panel 2.</small>";
  const tercatat = records.filter(r => ["tercatat", "menunggu_selesai", "selesai_disetujui", "selesai"].includes(r.status));
  $("selVerif").innerHTML = tercatat.map(r => `<option value="${r.id}">#${r.id} ${esc(nama(r.data.pemberi_id))} → ${esc(nama(r.data.penerima_id))} ${rp(r.data.nominal)}</option>`).join("") || `<option value="">Belum ada catatan tercatat</option>`;
  $("log").innerHTML = logs.map(l => `<li><time>${new Date(l.created_at).toLocaleString("id-ID")}</time>${esc(l.nama || "-")}: ${esc(l.aksi)}${l.detail ? " – " + esc(l.detail) : ""}</li>`).join("");
}
function kartu(r) {
  const d = r.data, aksi = [];
  if (r.status === "menunggu" && r.pihak_id === me.id) aksi.push(`<button data-a="setuju" data-id="${r.id}">Setuju</button><button class="bahaya" data-a="tolak" data-id="${r.id}">Tolak</button>`);
  const terlibat = r.pembuat_id === me.id || r.pihak_id === me.id, lawan = nama(r.pembuat_id === me.id ? r.pihak_id : r.pembuat_id);
  if (r.status === "tercatat" && terlibat) aksi.push(`<button class="sekunder" data-a="minta-selesai" data-id="${r.id}">Ajukan selesai</button>`);
  if (r.status === "menunggu_selesai" && terlibat) aksi.push(r.selesai_diminta_oleh === me.id ? `<small>Menunggu persetujuan ${esc(lawan)} untuk menyelesaikan catatan ini.</small>` : `<small>${esc(nama(r.selesai_diminta_oleh))} mengajukan catatan ini selesai.</small><button data-a="setuju-selesai" data-id="${r.id}">Setujui selesai</button><button class="bahaya" data-a="tolak-selesai" data-id="${r.id}">Tolak</button>`);
  if (r.status === "selesai_disetujui") aksi.push(me.role === "pengelola" ? `<button data-a="catat-selesai" data-id="${r.id}">Kirim hash penyelesaian ke Sepolia</button>` : `<small>Selesai disetujui kedua pihak. Menunggu pengelola mencatat ke blockchain.</small>`);
  if (r.status === "disetujui" && me.role === "pengelola") aksi.push(`<button data-a="catat" data-id="${r.id}">Kirim hash ke Sepolia</button>`);
  return `<article class="kartu"><header><strong>${esc(nama(d.pemberi_id))} → ${esc(nama(d.penerima_id))} · ${rp(d.nominal)}</strong><span class="badge s-${r.status}">${r.status.replaceAll("_", " ")}</span></header>
  <small>Jatuh tempo ${esc(d.jatuh_tempo)} · ${esc(d.keterangan)} · dibuat ${esc(nama(r.pembuat_id))}</small>
  ${r.hash ? `<span class="mono">hash: ${r.hash}</span>` : ""}${r.tx_hash ? `<span class="mono">tx: ${r.tx_hash}</span>` : ""}
  ${r.hash_selesai ? `<span class="mono">hash selesai: ${r.hash_selesai}</span>` : ""}${r.tx_selesai ? `<span class="mono">tx selesai: ${r.tx_selesai}</span>` : ""}
  ${aksi.length ? `<div class="baris">${aksi.join("")}</div>` : ""}</article>`;
}

function keluar() { token = null; me = null; users = records = logs = []; sessionStorage.clear(); $("hasil").hidden = true; render(); }
$("btnKeluar").onclick = keluar;
$("btnMasuk").onclick = jalan(async () => {
  const j = await api("/api/login", { method: "POST", body: { email: $("inEmail").value.trim(), password: $("inPass").value } });
  token = j.token; me = j.user; sessionStorage.setItem("token", token); sessionStorage.setItem("me", JSON.stringify(me));
  $("inPass").value = ""; await muat();
});

$("btnBuat").onclick = jalan(async () => {
  const body = { pihak_id: +$("selPihak").value, peran: $("selPeran").value, nominal: +$("inNominal").value, jatuh_tempo: $("inTempo").value, keterangan: $("inKet").value };
  if (!(body.nominal > 0) || !body.jatuh_tempo || !body.keterangan.trim()) throw new Error("Lengkapi nominal, jatuh tempo, dan keterangan.");
  await api("/api/records", { method: "POST", body });
  $("pesanBuat").textContent = "Terkirim. Menunggu persetujuan pihak lawan.";
  $("inNominal").value = $("inKet").value = ""; await muat();
});

$("daftar").onclick = e => {
  const a = e.target.dataset.a, id = e.target.dataset.id; if (!a) return;
  jalan(async () => { await api(`/api/records/${id}/${a}`, { method: "POST" }); await muat(); }, a.startsWith("catat") ? "Mengirim hash ke Sepolia, tunggu konfirmasi…" : "")();
};

$("btnVerif").onclick = jalan(async () => {
  const id = $("selVerif").value; if (!id) return;
  const v = await api(`/api/records/${id}/verifikasi`);
  const h = $("hasil"); h.hidden = false; h.className = "hasil " + (v.cocok ? "cocok" : "tidak");
  const w = t => new Date(t).toLocaleString("id-ID");
  let teks = v.cocok ? `Cocok: data #${id} sama dengan yang disetujui dan tercatat di blockchain (${w(v.waktu_chain)}).` : `Tidak cocok: data #${id} berbeda dari yang disetujui dan dicatat.`;
  if (v.selesai) teks += v.selesai.cocok ? ` Penyelesaian juga cocok dan tercatat di blockchain (${w(v.selesai.waktu_chain)}).` : " Penyelesaian TIDAK cocok dengan yang tercatat di blockchain.";
  if (v.selesai_tanpa_bukti) teks += " Catatan ini ditandai selesai sebelum fitur bukti penyelesaian ada, jadi status selesainya hanya di database, tanpa bukti blockchain.";
  h.textContent = teks;
  await muat();
}, "Memverifikasi…");

// ===== METAMASK (pola sama seperti repo Arisan) =====
async function hubungkan() {
  if (!window.ethereum) { $("wallet").textContent = "MetaMask tidak ditemukan"; return; }
  const p = new BrowserProvider(window.ethereum);
  await p.send("eth_requestAccounts", []);
  const net = await p.getNetwork(), alamat = await (await p.getSigner()).getAddress();
  $("wallet").textContent = (net.chainId === SEPOLIA_CHAIN_ID ? "Sepolia · " : "Pindah ke Sepolia · ") + alamat.slice(0, 8) + "…" + alamat.slice(-4);
}
$("btnWallet").onclick = () => hubungkan().catch(e => $("wallet").textContent = e.shortMessage || e.message);
if (window.ethereum) { window.ethereum.on("accountsChanged", () => $("wallet").textContent = "Akun berubah, hubungkan ulang"); window.ethereum.on("chainChanged", () => location.reload()); }

render();
if (token) muat().catch(() => keluar());
