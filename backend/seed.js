import "dotenv/config";
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";
// Akun demo (password semua: demo1234). Data fiktif.
const db = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
const hash = await bcrypt.hash("demo1234", 10);
for (const [nama, email, role] of [["Andi", "andi@lockin.test", "user"], ["Budi", "budi@lockin.test", "user"], ["Pengelola", "admin@lockin.test", "pengelola"]])
  await db.query("INSERT INTO users (nama,email,password_hash,role) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash)", [nama, email, hash, role]);
console.log("Seed selesai. Login: andi@lockin.test / budi@lockin.test / admin@lockin.test, password demo1234");
await db.end();
