import { BrowserProvider, Contract } from "ethers";
import { CONTRACT_ADDRESS, SEPOLIA_CHAIN_ID, API_URL } from "./config.js";

// Hash dihitung di backend (aturan format ada di komentar backend/server.js).
let token = sessionStorage.getItem("token"), me = JSON.parse(sessionStorage.getItem("me") || "null");
let users = [], records = [], logs = [], cfg = null;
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
const jalan = (fn, tunggu) => async (...a) => { try { if (tunggu) notif(tunggu); await fn(...a); if (tunggu) notif(""); } catch (e) { notif(e.shortMessage || e.message, true); } };

// ===== SMART CONTRACT (dipanggil langsung dari UI lewat MetaMask) =====
const ABI = [
  "function admin() view returns (address)",
  "function catat(bytes32 hash)",
  "function verifikasi(bytes32 hash) view returns (bool ada, uint256 waktu)"
];
async function ambilKontrak() {
  if (!window.ethereum) throw new Error("MetaMask tidak ditemukan.");
  const p = new BrowserProvider(window.ethereum);
  await p.send("eth_requestAccounts", []);
  if ((await p.getNetwork()).chainId !== SEPOLIA_CHAIN_ID) throw new Error("Pindahkan MetaMask ke jaringan Sepolia.");
  const signer = await p.getSigner();
  return { kontrak: new Contract(CONTRACT_ADDRESS, ABI, signer), alamat: await signer.getAddress() };
}
// Pengelola menandatangani catat(hash) di MetaMask, lalu backend diberi tahu tx_hash-nya.
async function catatKeChain(id, aksi) {
  const r = records.find(x => x.id == id), hash = aksi === "catat" ? r.hash : r.hash_selesai;
  const { kontrak, alamat } = await ambilKontrak();
  let tx_hash = null;
  const [sudahAda] = await kontrak.verifikasi(hash); // sudah tercatat tetapi database belum diperbarui: jangan kirim ulang
  if (!sudahAda) {
    if ((await kontrak.admin()).toLowerCase() !== alamat.toLowerCase()) throw new Error("Akun MetaMask ini bukan admin kontrak.");
    notif("Setujui transaksi di MetaMask, lalu tunggu konfirmasi…");
    const tx = await kontrak.catat(hash);
    await tx.wait();
    tx_hash = tx.hash;
  }
  await api(`/api/records/${id}/${aksi}`, { method: "POST", body: { tx_hash } });
}

// ===== SURAT PERINGATAN (isi dari backend/surat.js lewat /api/config) =====
const suratHtml = () => `<h3>${esc(cfg.surat.judul)}</h3><span>${esc(cfg.surat.pembuka)}</span><ol>${cfg.surat.poin.map(p => `<li>${esc(p)}</li>`).join("")}</ol>`;
const cekHtml = () => `<label class="cek"><input type="checkbox" class="paham"> ${esc(cfg.surat.centang)}</label>`;
function suratBuat() { // tampil di form buat catatan jika nominal >= batas
  const b = $("suratBuat"), perlu = cfg && +$("inNominal").value >= cfg.batas_peringatan;
  if (perlu && b.hidden) b.innerHTML = suratHtml() + cekHtml();
  b.hidden = !perlu;
}
$("inNominal").oninput = suratBuat;
async function unduhSurat(id) {
  const r = await fetch(API_URL + `/api/records/${id}/surat`, { headers: { Authorization: "Bearer " + token } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Gagal mengunduh surat");
  const a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = `surat-peringatan-lockin-${id}.pdf`; a.click(); URL.revokeObjectURL(a.href);
}

async function muat() {
  [users, records, logs, cfg] = await Promise.all([api("/api/users"), api("/api/records"), api("/api/logs"), api("/api/config")]);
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
  if (r.status === "menunggu" && r.pihak_id === me.id && r.peringatan) aksi.push(`<details open><summary>Surat peringatan (wajib dibaca sebelum menyetujui)</summary><div class="surat">${suratHtml()}</div></details>${cekHtml()}`);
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
  ${r.peringatan ? `<div class="baris"><small>Melewati batas peringatan (${rp(cfg.batas_peringatan)}).</small><button class="sekunder" data-a="surat" data-id="${r.id}">Unduh surat PDF</button></div>` : ""}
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
  if (!$("suratBuat").hidden) { if (!$("suratBuat").querySelector(".paham").checked) throw new Error("Nominal melewati batas peringatan. Baca surat dan centang pernyataan paham."); body.paham = true; }
  if (!(body.nominal > 0) || !body.jatuh_tempo || !body.keterangan.trim()) throw new Error("Lengkapi nominal, jatuh tempo, dan keterangan.");
  await api("/api/records", { method: "POST", body });
  $("pesanBuat").textContent = "Terkirim. Menunggu persetujuan pihak lawan.";
  $("inNominal").value = $("inKet").value = ""; await muat(); suratBuat();
});

$("daftar").onclick = e => {
  const a = e.target.dataset.a, id = e.target.dataset.id; if (!a) return;
  if (a === "surat") return jalan(() => unduhSurat(id))();
  jalan(async () => {
    const body = {};
    if (a === "setuju" && records.find(r => r.id == id)?.peringatan) {
      if (!e.target.closest(".kartu").querySelector(".paham")?.checked) throw new Error("Baca surat peringatan dan centang pernyataan paham dulu.");
      body.paham = true;
    }
    if (a === "catat" || a === "catat-selesai") await catatKeChain(id, a);
    else await api(`/api/records/${id}/${a}`, { method: "POST", body });
    await muat();
  }, a.startsWith("catat") ? "Menghubungkan ke MetaMask…" : "")();
};

$("btnVerif").onclick = jalan(async () => {
  const id = $("selVerif").value; if (!id) return;
  const v = await api(`/api/records/${id}/verifikasi`); // backend menghitung ulang hash dari database
  const { kontrak } = await ambilKontrak();
  const cek = async x => { // blockchain dibaca langsung oleh UI
    const [ada, waktu] = await kontrak.verifikasi(x.hash_dihitung);
    return { cocok: ada && x.hash_dihitung === x.hash_tersimpan, waktu: new Date(Number(waktu) * 1000).toLocaleString("id-ID") };
  };
  const awal = await cek(v), selesai = v.selesai && await cek(v.selesai);
  const cocok = awal.cocok && (!selesai || selesai.cocok);
  const h = $("hasil"); h.hidden = false; h.className = "hasil " + (cocok ? "cocok" : "tidak");
  let teks = awal.cocok ? `Cocok: data #${id} sama dengan yang disetujui dan tercatat di blockchain (${awal.waktu}).` : `Tidak cocok: data #${id} berbeda dari yang disetujui dan dicatat.`;
  if (selesai) teks += selesai.cocok ? ` Penyelesaian juga cocok dan tercatat di blockchain (${selesai.waktu}).` : " Penyelesaian TIDAK cocok dengan yang tercatat di blockchain.";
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
