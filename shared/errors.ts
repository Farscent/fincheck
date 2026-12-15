import type { Locale } from "./locale.ts";
// Stable codes are transport identifiers; display messages never become database identifiers.
export const errorMessages = {
  ALLOCATION_EXCEEDS_FUNDS: [
    "Alokasi melebihi dana yang tersedia.",
    "The allocation exceeds available funds.",
  ],
  ACKNOWLEDGE_PLAN: [
    "Tinjau dampaknya sebelum menyimpan.",
    "Review the impact before saving.",
  ],
  APPROVE_PROTECTED: [
    "Setujui penggunaan tabungan ini terlebih dahulu.",
    "Approve using these savings first.",
  ],
  ACCEPT_UNCOVERED: [
    "Setujui pencatatan pengeluaran yang belum tertutup.",
    "Approve recording the uncovered expense.",
  ],
  SERVER_VERSION_MISMATCH: [
    "Versi server FinCheck belum sesuai. Hentikan proses FinCheck lama, jalankan npm run dev dari folder proyek ini, lalu muat ulang halaman.",
    "The FinCheck backend is out of date. Stop the old FinCheck process, run npm run dev from this project, then reload the page.",
  ],
  LEDGER_MISMATCH: [
    "Catatan dan saldo belum selaras. Hentikan server lama dan hubungi pengelola untuk rekonsiliasi; data tidak diubah.",
    "The ledger and balances do not reconcile. Stop older server versions and contact the operator for reconciliation; no data was changed.",
  ],
  MAIL_UNAVAILABLE: [
    "Pengiriman email belum tersedia. Hubungi pengelola atau coba lagi nanti.",
    "Email delivery is unavailable. Contact the operator or try later.",
  ],
  EMAIL_NOT_VERIFIED: [
    "Verifikasi email sebelum masuk. Gunakan kirim verifikasi di bawah.",
    "Verify your email before signing in. Use the verification request below.",
  ],
  INVALID_ACCOUNT_TOKEN: [
    "Tautan tidak valid atau kedaluwarsa. Minta tautan baru.",
    "The link is invalid or expired. Request a new link.",
  ],
  RECONCILIATION_REQUIRED: [
    "Dana belum cukup untuk perubahan ini. Sesuaikan alokasi lalu coba lagi.",
    "There are not enough funds for this change. Adjust your allocation and try again.",
  ],
  RESERVED_FUNDS: [
    "Dana ini dicadangkan untuk tagihan. Ubah cadangan terlebih dahulu.",
    "These funds are reserved for bills. Update the reservation first.",
  ],
  BILL_NOT_FOUND: ["Tagihan tidak ditemukan.", "The bill was not found."],
  BILL_OVERPAYMENT: [
    "Nominal melebihi sisa tagihan.",
    "The amount exceeds the unpaid bill.",
  ],
  AI_INTERPRETATION_UNCLEAR: [
    "Nominal atau jenis catatan belum jelas. Tambahkan rincian atau gunakan formulir manual.",
    "The amount or record type is unclear. Add details or use the manual form.",
  ],
  INTERNAL_SERVER_ERROR: [
    "Terjadi masalah server. Coba lagi.",
    "An unexpected server error occurred. Please try again.",
  ],
  BACKEND_UNAVAILABLE: [
    "Server belum dapat dihubungi. Pastikan layanan API aktif, lalu coba lagi.",
    "The API server is unavailable. Check that it is running, then try again.",
  ],
  NETWORK_ERROR: [
    "Koneksi terputus. Sambungkan internet lalu coba lagi.",
    "Connection lost. Reconnect and try again.",
  ],
  TIMEOUT: [
    "Permintaan terlalu lama. Periksa koneksi dan coba lagi.",
    "The request timed out. Check your connection and try again.",
  ],
  EMPTY_RESPONSE: [
    "Server mengirim respons kosong. Coba lagi; jika berulang, periksa layanan API.",
    "The server returned an empty response. Try again; if it continues, check the API service.",
  ],
  INVALID_JSON: [
    "Respons server bukan JSON yang valid. Periksa layanan API dan konfigurasi proksi.",
    "The server response is not valid JSON. Check the API service and proxy configuration.",
  ],
  INVALID_CONTENT_TYPE: [
    "Server mengirim jenis respons yang salah. Periksa alamat API dan proksi.",
    "The server returned the wrong content type. Check the API URL and proxy.",
  ],
  INVALID_RESPONSE: [
    "Format respons API tidak sesuai. Muat ulang aplikasi atau periksa versi server.",
    "The API response format is incompatible. Reload the app or check the server version.",
  ],
  UNAUTHORIZED: [
    "Silakan masuk untuk melanjutkan.",
    "Please sign in to continue.",
  ],
  INVALID_CREDENTIALS: [
    "Email atau kata sandi tidak cocok.",
    "The email or password is incorrect.",
  ],
  EMAIL_EXISTS: [
    "Email sudah terdaftar. Masuk atau gunakan email lain.",
    "This email is already registered. Sign in or use another email.",
  ],
  FORBIDDEN_ORIGIN: [
    "Permintaan dari situs lain ditolak.",
    "Requests from another site are not allowed.",
  ],
  JSON_REQUIRED: [
    "Gunakan format JSON untuk permintaan ini.",
    "This request requires JSON.",
  ],
  VALIDATION_ERROR: [
    "Periksa isian: data belum valid atau melewati batas yang diizinkan.",
    "Check your inputs: a value is invalid or outside the allowed limits.",
  ],
  INVALID_REQUEST_JSON: [
    "Isi permintaan bukan JSON yang valid.",
    "The request body is not valid JSON.",
  ],
  PAYLOAD_TOO_LARGE: [
    "Data terlalu besar. Persingkat isian dan coba lagi.",
    "The request is too large. Shorten your input and try again.",
  ],
  NOT_FOUND: ["Endpoint tidak ditemukan.", "The API endpoint was not found."],
  RATE_LIMITED: [
    "Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.",
    "Too many requests. Please wait before trying again.",
  ],
  STALE_STATE: [
    "Data berubah. Muat ulang sebelum menyimpan.",
    "Your data has changed. Reload it before saving.",
  ],
  STALE_PLAN: [
    "Saldo berubah. Buat pratinjau baru sebelum konfirmasi.",
    "Your balances have changed. Generate a new preview before confirming.",
  ],
  INITIAL_BALANCE_ONLY: [
    "Saldo awal hanya dapat diisi saat mulai.",
    "Opening savings can only be entered during onboarding.",
  ],
  ONBOARDING_REQUIRED: [
    "Lengkapi profil terlebih dahulu.",
    "Complete your financial profile first.",
  ],
  COMMAND_CONFLICT: [
    "ID permintaan sudah digunakan.",
    "This operation ID has already been used.",
  ],
  BALANCE_LIMIT: [
    "Saldo melebihi batas aplikasi.",
    "The balance exceeds the application limit.",
  ],
  GOAL_LIMIT: ["Maksimal 30 tujuan.", "You can have up to 30 goals."],
  GOAL_NOT_FOUND: [
    "Tujuan tidak ditemukan.",
    "The financial goal was not found.",
  ],
  GOAL_INSUFFICIENT: [
    "Nominal melebihi dana tujuan.",
    "The amount exceeds the goal savings.",
  ],
  ENVELOPE_INSUFFICIENT: [
    "Nominal melebihi saldo amplop.",
    "The amount exceeds the envelope balance.",
  ],
  LESSON_NOT_FOUND: ["Materi tidak ditemukan.", "The lesson was not found."],
  QUIZ_INCORRECT: [
    "Belum tepat. Baca kembali materi dan coba lagi.",
    "Not quite right. Review the lesson and try again.",
  ],
  FEATURE_RETIRED: [
    "Fitur ini sudah dihentikan.",
    "This feature has been retired.",
  ],
  REGISTRATION_CLOSED: [
    "Pendaftaran ditutup. Kamu bisa mencoba demo.",
    "Registration is closed. You can try the demo.",
  ],
  PERSONAL_CONTEXT_REQUIRED: [
    "Izinkan penggunaan catatan akun untuk pertanyaan ini.",
    "Allow access to your account records for this question.",
  ],
  DEMO_BUSY: [
    "Demo sedang penuh. Coba lagi nanti.",
    "The demo is full. Try again shortly.",
  ],
  ACCOUNT_NOT_FOUND: ["Akun tidak ditemukan.", "The account was not found."],
  ACCOUNT_ARCHIVED: [
    "Akun ini sudah diarsipkan. Pulihkan dulu untuk memakainya.",
    "This account is archived. Restore it before using it.",
  ],
  ACCOUNT_LIMIT: [
    "Maksimal 20 akun aktif. Arsipkan akun yang tidak dipakai.",
    "You can have up to 20 active accounts. Archive one you no longer use.",
  ],
  ACCOUNT_NOT_EMPTY: [
    "Kosongkan saldo atau lunasi kartu ini sebelum mengarsipkannya.",
    "Empty this balance or pay off this card before archiving it.",
  ],
  ACCOUNT_LAST: [
    "Simpan setidaknya satu akun tunai, tabungan, atau debit yang aktif.",
    "Keep at least one active cash, savings or debit account.",
  ],
  ACCOUNT_INSUFFICIENT: [
    "Saldo akun asal belum cukup untuk pemindahan ini.",
    "The source account does not have enough for this transfer.",
  ],
  CARD_NO_INCOME: [
    "Pemasukan tidak dapat dicatat ke kartu kredit. Pilih akun tunai, tabungan, atau debit.",
    "Income cannot be recorded to a credit card. Choose a cash, savings or debit account.",
  ],
  CARD_PAYMENT_EXCEEDS: [
    "Pembayaran melebihi tagihan kartu yang tercatat.",
    "The payment is more than the recorded card balance owed.",
  ],
  TRANSFER_INVALID: [
    "Pilih dua akun berbeda. Kartu kredit hanya bisa menjadi tujuan pembayaran.",
    "Choose two different accounts. A credit card can only receive a payment.",
  ],
  TRANSFER_NOT_FOUND: [
    "Pemindahan tidak ditemukan.",
    "The transfer was not found.",
  ],
  GOAL_BELOW_SAVED: [
    "Target tidak boleh lebih kecil dari dana yang sudah terkumpul.",
    "The target cannot be less than the savings already recorded.",
  ],
} as const;
export type ErrorCode = keyof typeof errorMessages;
export function errorMessage(code: string, locale: Locale = "id-ID") {
  return (
    errorMessages[code as ErrorCode]?.[locale === "en-US" ? 1 : 0] ??
    errorMessages.INTERNAL_SERVER_ERROR[locale === "en-US" ? 1 : 0]
  );
}
export const legacyErrors: Record<string, ErrorCode> = {
  "Target tidak boleh lebih kecil dari dana yang sudah terkumpul.":
    "GOAL_BELOW_SAVED",
  "Email sudah terdaftar. Masuk atau gunakan email lain.": "EMAIL_EXISTS",
  "Email atau kata sandi tidak cocok.": "INVALID_CREDENTIALS",
  "ID permintaan sudah digunakan.": "COMMAND_CONFLICT",
  "Data berubah. Muat ulang sebelum menyimpan.": "STALE_STATE",
  "Saldo awal hanya dapat diisi saat mulai.": "INITIAL_BALANCE_ONLY",
  "Lengkapi profil terlebih dahulu.": "ONBOARDING_REQUIRED",
  "Saldo berubah. Buat pratinjau baru sebelum konfirmasi.": "STALE_PLAN",
  "Saldo melebihi batas aplikasi.": "BALANCE_LIMIT",
  "Maksimal 30 tujuan.": "GOAL_LIMIT",
  "Tujuan tidak ditemukan.": "GOAL_NOT_FOUND",
  "Nominal melebihi dana tujuan.": "GOAL_INSUFFICIENT",
  "Nominal melebihi saldo amplop.": "ENVELOPE_INSUFFICIENT",
  "Materi tidak ditemukan.": "LESSON_NOT_FOUND",
  "Belum tepat. Baca kembali materi dan coba lagi.": "QUIZ_INCORRECT",
};
