import "dotenv/config";
import express from "express";
import cors from "cors";
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { JsonRpcProvider, Wallet, Contract } from "ethers";

// ===== ATURAN HASH (harus sama dengan frontend) =====
// teks = pemberi_id|penerima_id|nominal (2 desimal)|jatuh_tempo (YYYY-MM-DD)|keterangan (trim)|salt
// hash = "0x" + SHA-256(teks) hex huruf kecil. Salt: 32 hex, dibuat saat catatan disetujui.
// Hanya hash yang masuk blockchain; data asli tetap di MySQL.
const kanon = (d, salt) => [d.pemberi_id, d.penerima_id, Number(d.nominal).toFixed(2), d.jatuh_tempo, String(d.keterangan).trim(), salt].join("|");
const hitungHash = (d, salt) => "0x" + crypto.createHash("sha256").update(kanon(d, salt)).digest("hex");

const db = mysql.createPool({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
const kontrak = process.env.ADMIN_PRIVATE_KEY && process.env.CONTRACT_ADDRESS
  ? new Contract(process.env.CONTRACT_ADDRESS,
      ["function catat(bytes32 hash)", "function verifikasi(bytes32 hash) view returns (bool ada, uint256 waktu)"],
      new Wallet(process.env.ADMIN_PRIVATE_KEY, new JsonRpcProvider(process.env.RPC_URL)))
  : null;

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
  const { pihak_id, peran, nominal, jatuh_tempo, keterangan } = req.body;
  if (!(nominal > 0) || !jatuh_tempo || !keterangan?.trim() || !pihak_id || pihak_id === req.user.id) return res.status(400).json({ error: "Data tidak lengkap" });
  const saya = peran === "pemberi";
  const data = { pemberi_id: saya ? req.user.id : pihak_id, penerima_id: saya ? pihak_id : req.user.id, nominal: Number(nominal), jatuh_tempo, keterangan: keterangan.trim() };
  const [r] = await db.query("INSERT INTO records (pembuat_id,pihak_id,data,status) VALUES (?,?,?,'menunggu')", [req.user.id, pihak_id, JSON.stringify(data)]);
  await db.query("INSERT INTO approvals (record_id,user_id) VALUES (?,?)", [r.insertId, pihak_id]);
  await log(req.user.id, r.insertId, "buat", `dikirim ke user ${pihak_id}`);
  res.status(201).json({ id: r.insertId });
}));

// Setuju: hanya pihak lawan, hanya saat 'menunggu'. Setelah ini data terkunci (tidak ada endpoint edit).
app.post("/api/records/:id/setuju", auth, h(async (req, res) => {
  const r = await ambil(req, res); if (!r) return;
  if (r.pihak_id !== req.user.id || r.status !== "menunggu") return res.status(403).json({ error: "Tidak bisa menyetujui catatan ini" });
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

// Kirim hash ke Sepolia: hanya pengelola, hanya catatan 'disetujui'.
app.post("/api/records/:id/catat", auth, h(async (req, res) => {
  if (req.user.role !== "pengelola") return res.status(403).json({ error: "Hanya pengelola" });
  if (!kontrak) return res.status(503).json({ error: "Isi ADMIN_PRIVATE_KEY dan CONTRACT_ADDRESS di .env" });
  const r = await ambil(req, res); if (!r) return;
  if (r.status !== "disetujui") return res.status(400).json({ error: "Catatan belum disetujui atau sudah tercatat" });
  const tx = await kontrak.catat(r.hash);
  await tx.wait();
  const [, waktu] = await kontrak.verifikasi(r.hash);
  await db.query("UPDATE records SET status='tercatat', tx_hash=?, waktu_chain=? WHERE id=?", [tx.hash, new Date(Number(waktu) * 1000), r.id]);
  await log(req.user.id, r.id, "catat", tx.hash);
  res.json({ tx_hash: tx.hash });
}));

// Selesai: hanya pemberi hutang, hanya catatan 'tercatat'. Hash di blockchain tidak berubah.
app.post("/api/records/:id/selesai", auth, h(async (req, res) => {
  const r = await ambil(req, res); if (!r) return;
  if (r.data.pemberi_id !== req.user.id || r.status !== "tercatat") return res.status(403).json({ error: "Tidak bisa menandai selesai catatan ini" });
  await db.query("UPDATE records SET status='selesai', selesai_at=NOW() WHERE id=?", [r.id]);
  await log(req.user.id, r.id, "selesai");
  res.json({ ok: true });
}));

// Verifikasi: hitung ulang hash dari data di database, lalu cocokkan dengan hash tersimpan DAN hash di blockchain.
app.get("/api/records/:id/verifikasi", auth, h(async (req, res) => {
  if (!kontrak) return res.status(503).json({ error: "Isi ADMIN_PRIVATE_KEY dan CONTRACT_ADDRESS di .env" });
  const r = await ambil(req, res); if (!r) return;
  if (!["tercatat", "selesai"].includes(r.status)) return res.status(400).json({ error: "Catatan belum tercatat di blockchain" });
  const baru = hitungHash(r.data, r.salt);
  const [ada, waktu] = await kontrak.verifikasi(baru);
  const cocok = ada && baru === r.hash;
  await log(req.user.id, r.id, "verifikasi", cocok ? "cocok" : "tidak cocok");
  res.json({ cocok, hash_dihitung: baru, hash_tersimpan: r.hash, waktu_chain: ada ? new Date(Number(waktu) * 1000) : null });
}));

app.get("/api/logs", auth, h(async (req, res) => {
  const [rows] = req.user.role === "pengelola"
    ? await db.query("SELECT l.*, u.nama FROM activity_logs l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.id DESC LIMIT 100")
    : await db.query("SELECT l.*, u.nama FROM activity_logs l LEFT JOIN users u ON u.id=l.user_id WHERE l.user_id=? OR l.record_id IN (SELECT id FROM records WHERE pembuat_id=? OR pihak_id=?) ORDER BY l.id DESC LIMIT 100", [req.user.id, req.user.id, req.user.id]);
  res.json(rows);
}));

app.listen(process.env.PORT || 3000, () => console.log("LockIn API jalan di port " + (process.env.PORT || 3000)));
