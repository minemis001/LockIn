import PDFDocument from "pdfkit";

// Isi surat peringatan. Satu sumber: dipakai untuk tampilan di web (lewat /api/config) dan untuk PDF.
export const SURAT_JUDUL = "Surat Peringatan Pencatatan Transaksi";
export const SURAT_PEMBUKA = "Catatan ini memiliki nominal yang tergolong besar. Sebelum disetujui, kedua pihak diminta membaca dan memahami hal-hal berikut:";
export const SURAT_POIN = [
  "LockIn hanya media pencatatan. LockIn menjaga integritas aktivitas kedua pihak: bahwa catatan ini pernah dibuat, disetujui, dan isinya tidak berubah sejak saat itu.",
  "Pencatatan ini bukan untuk merusak hubungan kedua pihak, melainkan untuk menjaga perjanjian yang telah disepakati bersama.",
  "LockIn tidak menjamin pembayaran dan tidak menjamin kebenaran isi catatan. LockIn hanya mendeteksi jika data berubah, tidak mencegah dan tidak memulihkannya.",
  "LockIn bukan pengganti akta atau proses hukum.",
  "Untuk nominal besar, kedua pihak disarankan membuat perjanjian tertulis resmi di luar aplikasi.",
];
export const SURAT_CENTANG = "Saya paham aplikasi ini hanya media pencatatan";

const rp = n => "Rp " + Number(n).toLocaleString("id-ID");

export function buatSuratPdf(stream, { id, data, pemberi, penerima, batas }) {
  const doc = new PDFDocument({ size: "A4", margin: 60 });
  doc.pipe(stream);
  doc.font("Helvetica-Bold").fontSize(16).text(SURAT_JUDUL, { align: "center" });
  doc.font("Helvetica").fontSize(10).fillColor("#555").text("LockIn: Agree, Record, Verify", { align: "center" }).fillColor("#000");
  doc.moveDown(1.5);
  doc.fontSize(11);
  [["Nomor catatan", "#" + id], ["Pemberi", pemberi], ["Penerima", penerima], ["Nominal", rp(data.nominal)], ["Jatuh tempo", data.jatuh_tempo], ["Keterangan", data.keterangan], ["Batas peringatan", rp(batas)]].forEach(([k, v]) => {
    const y = doc.y; doc.text(k, 60, y, { width: 120 }); doc.text(": " + v, 180, y, { width: 355 });
  });
  doc.x = 60;
  doc.moveDown(1.2);
  doc.text(SURAT_PEMBUKA, { align: "justify" });
  doc.moveDown(0.6);
  SURAT_POIN.forEach((p, i) => { doc.text(`${i + 1}. ${p}`, { align: "justify", indent: 0 }); doc.moveDown(0.4); });
  doc.moveDown(0.8);
  doc.text(`Dengan menyetujui catatan ini, kedua pihak menyatakan: "${SURAT_CENTANG}". Pernyataan ini dicatat di riwayat aktivitas.`, { align: "justify" });
  doc.moveDown(2);
  doc.fontSize(9).fillColor("#555").text("Dicetak: " + new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) + " WIB. Surat ini bersifat informasi, bukan dokumen hukum.");
  doc.end();
}
