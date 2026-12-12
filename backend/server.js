import "dotenv/config";
import express from "express";
import cors from "cors";
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { JsonRpcProvider, Contract, Interface } from "ethers";
import { SURAT_JUDUL, SURAT_PEMBUKA, SURAT_POIN, SURAT_CENTANG, buatSuratPdf } from "./surat.js";

// Batas nominal peringatan (rupiah). Ubah di .env. Nominal >= batas: kedua pihak wajib centang "Saya paham".
const BATAS = Number(process.env.BATAS_PERINGATAN) || 1000000;

// ===== ATURAN HASH (harus sama dengan frontend) =====
// teks = pemberi_id|penerima_id|nominal (2 desimal)|jatuh_tempo (YYYY-MM-DD)|keterangan (trim)|salt
// hash = "0x" + SHA-256(teks) hex huruf kecil. Salt: 32 hex, dibuat saat catatan disetujui.
// Hanya hash yang masuk blockchain; data asli tetap di MySQL.
const kanon = (d, salt) => [d.pemberi_id, d.penerima_id, Number(d.nominal).toFixed(2), d.jatuh_tempo, String(d.keterangan).trim(), salt].join("|");
const hitungHash = (d, salt) => "0x" + crypto.createHash("sha256").update(kanon(d, salt)).digest("hex");

// ===== ATURAN HASH PENYELESAIAN =====
// teks = "selesai"|hash catatan awal|id catatan|pemberi_id|penerima_id|selesai_ts (detik Unix, bilangan bulat)|salt_selesai
// hash_selesai = "0x" + SHA-256(teks). Dibuat saat pihak lawan menyetujui selesai, lalu dicatat ke Sepolia oleh pengelola lewat MetaMask.
// Karena hash catatan awal ikut di dalamnya, perubahan pada catatan awal juga merusak hash penyelesaian.
const hitungHashSelesai = r => "0x" + crypto.createHash("sha256").update(["selesai", r.hash, r.id, r.data.pemberi_id, r.data.penerima_id, r.selesai_ts, r.salt_selesai].join("|")).digest("hex");

const db = mysql.createPool({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
// Backend hanya MEMBACA blockchain. Transaksi ditandatangani pengelola di frontend lewat MetaMask.
const ABI = [
  "function verifikasi(bytes32 hash) view returns (bool ada, uint256 waktu)",
  "event Dicatat(bytes32 indexed hash, uint256 waktu, address indexed oleh)"
];
const rpc = new JsonRpcProvider(process.env.RPC_URL);
const kontrak = process.env.CONTRACT_ADDRESS ? new Contract(process.env.CONTRACT_ADDRESS, ABI, rpc) : null;
const iface = new Interface(ABI);

// Pastikan hash benar sudah ada di kontrak. Jika tx_hash dikirim, transaksinya harus memuat event hash tersebut.
async function cekChain(hash, tx_hash) {
  if (tx_hash) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(tx_hash)) throw new Error("tx_hash tidak valid");
    const rc = await rpc.waitForTransaction(tx_hash, 1, 60000);
    const sah = rc?.status === 1 && rc.logs.some(l => l.address.toLowerCase() === process.env.CONTRACT_ADDRESS.toLowerCase() && iface.parseLog(l)?.args.hash === hash);
    if (!sah) throw new Error("Transaksi tidak mencatat hash catatan ini");
  }
  const [ada, waktu] = await kontrak.verifikasi(hash);
  if (!ada) throw new Error("Hash belum ada di blockchain");
  return new Date(Number(waktu) * 1000);
}

const app = express();
app.use(cors({ origin: "http://localhost:5173" }), express.json());
const h = fn => (req, res) => fn(req, res).catch(e => res.status(500).json({ error: e.shortMessage || e.message }));
const parse = v => (typeof v === "string" ? JSON.parse(v) : v); // MariaDB (XAMPP) mengembalikan JSON sebagai teks
const log = (user_id, record_id, aksi, detail = null) => db.query("INSERT INTO activity_logs (user_id,record_id,aksi,detail) VALUES (?,?,?,?)", [user_id, record_id, aksi, detail]);

function auth(req, res, next) {
  try { req.user = jwt.verify((req.headers.authorization || "").replace("Bearer ", ""), process.env.JWT_SECRET); next(); }
  catch { res.status(401).json({ error: "Belum login" }); }
}
const bisaLihat = (u, r) => u.role === "pengelola" || r.pembuat_id === u.id || r.pihak_id === u.id;
async function ambil(req, res) { // catatan yang bukan milik user dibalas 404
  const [[r]] = await db.query("SELECT * FROM records WHERE id=?", [req.params.id]);
  if (!r || !bisaLihat(req.user, r)) { res.status(404).json({ error: "Catatan tidak ditemukan" }); return null; }
  r.data = parse(r.data); return r;
}

app.post("/api/login", h(async (req, res) => {
  const [[u]] = await db.query("SELECT * FROM users WHERE email=?", [req.body.email]);
  if (!u || !(await bcrypt.compare(req.body.password || "", u.password_hash))) return res.status(401).json({ error: "Email atau password salah" });
  await log(u.id, null, "login");
  res.json({ token: jwt.sign({ id: u.id, nama: u.nama, role: u.role }, process.env.JWT_SECRET, { expiresIn: "8h" }), user: { id: u.id, nama: u.nama, role: u.role } });
}));

app.get("/api/config", auth, (req, res) => res.json({ batas_peringatan: BATAS, surat: { judul: SURAT_JUDUL, pembuka: SURAT_PEMBUKA, poin: SURAT_POIN, centang: SURAT_CENTANG } }));

app.get("/api/users", auth, h(async (req, res) => {
  const [rows] = await db.query("SELECT id,nama,role FROM users WHERE role='user' AND id<>?", [req.user.id]);
  res.json(rows);
}));

app.get("/api/records", auth, h(async (req, res) => {
  const [rows] = req.user.role === "pengelola"
    ? await db.query("SELECT * FROM records ORDER BY id DESC")
    : await db.query("SELECT * FROM records WHERE pembuat_id=? OR pihak_id=? ORDER BY id DESC", [req.user.id, req.user.id]);
  res.json(rows.map(r => ({ ...r, data: parse(r.data) })));
}));

app.post("/api/records", auth, h(async (req, res) => {
  const { pihak_id, peran, nominal, jatuh_tempo, keterangan, paham } = req.body;
  if (!(nominal > 0) || !jatuh_tempo || !keterangan?.trim() || !pihak_id || pihak_id === req.user.id) return res.status(400).json({ error: "Data tidak lengkap" });
  const peringatan = Number(nominal) >= BATAS ? 1 : 0;
  if (peringatan && paham !== true) return res.status(400).json({ error: "Nominal melewati batas peringatan. Centang pernyataan paham terlebih dahulu." });
  const saya = peran === "pemberi";
  const data = { pemberi_id: saya ? req.user.id : pihak_id, penerima_id: saya ? pihak_id : req.user.id, nominal: Number(nominal), jatuh_tempo, keterangan: keterangan.trim() };
  const [r] = await db.query("INSERT INTO records (pembuat_id,pihak_id,data,status,peringatan) VALUES (?,?,?,'menunggu',?)", [req.user.id, pihak_id, JSON.stringify(data), peringatan]);
  await db.query("INSERT INTO approvals (record_id,user_id) VALUES (?,?)", [r.insertId, pihak_id]);
  await log(req.user.id, r.insertId, "buat", `dikirim ke user ${pihak_id}`);
  if (peringatan) await log(req.user.id, r.insertId, "paham_peringatan", "pembuat centang saat membuat catatan");
  res.status(201).json({ id: r.insertId });
}));

// Setuju: hanya pihak lawan, hanya saat 'menunggu'. Setelah ini data terkunci (tidak ada endpoint edit).
app.post("/api/records/:id/setuju", auth, h(async (req, res) => {
  const r = await ambil(req, res); if (!r) return;
  if (r.pihak_id !== req.user.id || r.status !== "menunggu") return res.status(403).json({ error: "Tidak bisa menyetujui catatan ini" });
  if (r.peringatan && req.body?.paham !== true) return res.status(400).json({ error: "Catatan ini melewati batas peringatan. Centang pernyataan paham terlebih dahulu." });
  if (r.peringatan) await log(req.user.id, r.id, "paham_peringatan", "penyetuju centang saat menyetujui catatan");
  const salt = crypto.randomBytes(16).toString("hex");
  await db.query("UPDATE records SET status='disetujui', salt=?, hash=? WHERE id=?", [salt, hitungHash(r.data, salt), r.id]);
  await db.query("UPDATE approvals SET keputusan='setuju', waktu=NOW() WHERE record_id=? AND user_id=?", [r.id, req.user.id]);
  await log(req.user.id, r.id, "setuju");
  res.json({ ok: true });
}));

app.post("/api/records/:id/tolak", auth, h(async (req, res) => {
  const r = await ambil(req, res); if (!r) return;
  if (r.pihak_id !== req.user.id || r.status !== "menunggu") return res.status(403).json({ error: "Tidak bisa menolak catatan ini" });
  await db.query("UPDATE records SET status='ditolak' WHERE id=?", [r.id]);
  await db.query("UPDATE approvals SET keputusan='tolak', alasan=?, waktu=NOW() WHERE record_id=? AND user_id=?", [req.body.alasan || null, r.id, req.user.id]);
  await log(req.user.id, r.id, "tolak");
  res.json({ ok: true });
}));

// Surat peringatan PDF: hanya untuk catatan yang melewati batas, hanya pihak terkait atau pengelola.
app.get("/api/records/:id/surat", auth, h(async (req, res) => {
  const r = await ambil(req, res); if (!r) return;
  if (!r.peringatan) return res.status(400).json({ error: "Catatan ini tidak melewati batas peringatan" });
  const [us] = await db.query("SELECT id,nama FROM users WHERE id IN (?,?)", [r.data.pemberi_id, r.data.penerima_id]);
  const n = id => us.find(u => u.id === id)?.nama || "#" + id;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="surat-peringatan-lockin-${r.id}.pdf"`);
  buatSuratPdf(res, { id: r.id, data: r.data, pemberi: n(r.data.pemberi_id), penerima: n(r.data.penerima_id), batas: BATAS });
}));

// Simpan hasil pencatatan (transaksi dikirim frontend): hanya pengelola, hanya catatan 'disetujui'.
app.post("/api/records/:id/catat", auth, h(async (req, res) => {
  if (req.user.role !== "pengelola") return res.status(403).json({ error: "Hanya pengelola" });
  if (!kontrak) return res.status(503).json({ error: "Isi CONTRACT_ADDRESS di .env" });
  const r = await ambil(req, res); if (!r) return;
  if (r.status !== "disetujui") return res.status(400).json({ error: "Catatan belum disetujui atau sudah tercatat" });
  const tx_hash = req.body?.tx_hash || null;
  const waktu = await cekChain(r.hash, tx_hash);
  await db.query("UPDATE records SET status='tercatat', tx_hash=?, waktu_chain=? WHERE id=?", [tx_hash, waktu, r.id]);
  await log(req.user.id, r.id, "catat", tx_hash);
  res.json({ tx_hash });
}));

// ===== SELESAI DENGAN PERSETUJUAN DUA PIHAK =====
// Alur: tercatat -> menunggu_selesai -> selesai_disetujui -> selesai (hash penyelesaian tercatat di Sepolia).
// Jika pihak lawan menolak, status kembali ke tercatat.
const terlibat = (u, r) => r.pembuat_id === u.id || r.pihak_id === u.id;

app.post("/api/records/:id/minta-selesai", auth, h(async (req, res) => {
  const r = await ambil(req, res); if (!r) return;
  if (!terlibat(req.user, r) || r.status !== "tercatat") return res.status(403).json({ error: "Tidak bisa mengajukan selesai untuk catatan ini" });
  await db.query("UPDATE records SET status='menunggu_selesai', selesai_diminta_oleh=? WHERE id=?", [req.user.id, r.id]);
  await log(req.user.id, r.id, "minta_selesai");
  res.json({ ok: true });
}));

app.post("/api/records/:id/tolak-selesai", auth, h(async (req, res) => {
  const r = await ambil(req, res); if (!r) return;
  if (!terlibat(req.user, r) || r.status !== "menunggu_selesai" || r.selesai_diminta_oleh === req.user.id) return res.status(403).json({ error: "Tidak bisa menolak pengajuan selesai ini" });
  await db.query("UPDATE records SET status='tercatat', selesai_diminta_oleh=NULL WHERE id=?", [r.id]);
  await log(req.user.id, r.id, "tolak_selesai");
  res.json({ ok: true });
}));

// Setuju selesai: hanya pihak lawan dari yang mengajukan. Di sini hash penyelesaian dihitung dan dikunci.
app.post("/api/records/:id/setuju-selesai", auth, h(async (req, res) => {
  const r = await ambil(req, res); if (!r) return;
  if (!terlibat(req.user, r) || r.status !== "menunggu_selesai" || r.selesai_diminta_oleh === req.user.id) return res.status(403).json({ error: "Tidak bisa menyetujui selesai untuk catatan ini" });
  const ts = Math.floor(Date.now() / 1000), salt = crypto.randomBytes(16).toString("hex");
  const hash = hitungHashSelesai({ ...r, selesai_ts: ts, salt_selesai: salt });
  await db.query("UPDATE records SET status='selesai_disetujui', selesai_ts=?, salt_selesai=?, hash_selesai=? WHERE id=?", [ts, salt, hash, r.id]);
  await log(req.user.id, r.id, "setuju_selesai");
  res.json({ ok: true });
}));

// Simpan hasil pencatatan penyelesaian: hanya pengelola, hanya catatan 'selesai_disetujui'.
app.post("/api/records/:id/catat-selesai", auth, h(async (req, res) => {
  if (req.user.role !== "pengelola") return res.status(403).json({ error: "Hanya pengelola" });
  if (!kontrak) return res.status(503).json({ error: "Isi CONTRACT_ADDRESS di .env" });
  const r = await ambil(req, res); if (!r) return;
  if (r.status !== "selesai_disetujui") return res.status(400).json({ error: "Penyelesaian belum disetujui kedua pihak atau sudah tercatat" });
  const tx_hash = req.body?.tx_hash || null;
  const waktu = await cekChain(r.hash_selesai, tx_hash);
  await db.query("UPDATE records SET status='selesai', tx_selesai=?, waktu_selesai_chain=?, selesai_at=NOW() WHERE id=?", [tx_hash, waktu, r.id]);
  await log(req.user.id, r.id, "catat_selesai", tx_hash);
  res.json({ tx_hash });
}));

// Verifikasi: hitung ulang hash dari data di database, lalu cocokkan dengan hash tersimpan DAN hash di blockchain.
// Untuk catatan 'selesai', hash penyelesaian ikut diperiksa dengan cara yang sama.
app.get("/api/records/:id/verifikasi", auth, h(async (req, res) => {
  if (!kontrak) return res.status(503).json({ error: "Isi CONTRACT_ADDRESS di .env" });
  const r = await ambil(req, res); if (!r) return;
  if (!["tercatat", "menunggu_selesai", "selesai_disetujui", "selesai"].includes(r.status)) return res.status(400).json({ error: "Catatan belum tercatat di blockchain" });
  const baru = hitungHash(r.data, r.salt);
  const [ada, waktu] = await kontrak.verifikasi(baru);
  const cocokAwal = ada && baru === r.hash;
  let selesai = null;
  if (r.status === "selesai" && r.hash_selesai) {
    const bs = hitungHashSelesai(r);
    const [adaS, waktuS] = await kontrak.verifikasi(bs);
    selesai = { cocok: adaS && bs === r.hash_selesai, hash_dihitung: bs, hash_tersimpan: r.hash_selesai, waktu_chain: adaS ? new Date(Number(waktuS) * 1000) : null };
  }
  const cocok = cocokAwal && (!selesai || selesai.cocok);
  await log(req.user.id, r.id, "verifikasi", cocok ? "cocok" : "tidak cocok");
  res.json({ cocok, cocok_awal: cocokAwal, hash_dihitung: baru, hash_tersimpan: r.hash, waktu_chain: ada ? new Date(Number(waktu) * 1000) : null, selesai, selesai_tanpa_bukti: r.status === "selesai" && !r.hash_selesai });
}));

app.get("/api/logs", auth, h(async (req, res) => {
  const [rows] = req.user.role === "pengelola"
    ? await db.query("SELECT l.*, u.nama FROM activity_logs l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.id DESC LIMIT 100")
    : await db.query("SELECT l.*, u.nama FROM activity_logs l LEFT JOIN users u ON u.id=l.user_id WHERE l.user_id=? OR l.record_id IN (SELECT id FROM records WHERE pembuat_id=? OR pihak_id=?) ORDER BY l.id DESC LIMIT 100", [req.user.id, req.user.id, req.user.id]);
  res.json(rows);
}));

app.listen(process.env.PORT || 3000, () => console.log("LockIn API jalan di port " + (process.env.PORT || 3000)));
