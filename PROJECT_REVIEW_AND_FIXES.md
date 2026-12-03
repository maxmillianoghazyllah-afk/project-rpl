# Project Review: Finding Bugs, Fixing Bugs & Adding Small Features

**Proyek:** Sistem Antrean Kantin Digital (`KantinQueue`)
**Cakupan Review:** Backend (`backend/src/**`), Frontend (`frontend/src/**`), dan Automated Tests (`backend/tests/**`)

---

## 1. Finding Bugs & Fixing Bugs (Temuan & Perbaikan)

Berikut daftar bug nyata yang ditemukan selama code review menyeluruh beserta akar masalah dan implementasi perbaikannya:

### 🐛 Bug #12: JWT Tampering / Invalid Token Fallback Bypass (`backend/src/middleware/auth.ts`)
- **Temuan (*Finding*):**
  Pada `authenticate()`, header demo `x-user-role: SELLER` diperiksa lebih dulu sebelum `Authorization: Bearer <token>`, dan ketika `jwt.verify()` melempar error (token kedaluwarsa/dipalsukan), kode justru melakukan fallback ke `CUSTOMER` jika `x-user-role` ikut dikirim, alih-alih menolak request. Selain itu, `parseInt(headerUserId, 10)` tidak memiliki penjagaan `isNaN`.
- **Perbaikan (*Fix*):**
  1. Verifikasi `Authorization: Bearer <token>` diprioritaskan paling awal; token tidak valid langsung ditolak dengan HTTP `401 Unauthorized`.
  2. Header demo `x-user-role` (`SELLER` / `CUSTOMER`) hanya berlaku sebagai fallback jika tidak ada `Bearer` token yang dikirim, dengan validasi `!isNaN(parsedHeaderId) && parsedHeaderId > 0`.

### 🐛 Bug #13: IDOR Detail Pesanan, Re-konfirmasi Pesanan Batal & Transisi Status Ilegal (`order.controller.ts`, `payment.controller.ts`, `order.service.ts`)
- **Temuan (*Finding*):**
  1. `getOrderById` mengembalikan data pesanan pelanggan lain (termasuk nama & email) tanpa validasi kepemilikan `order.userId === req.user.id`.
  2. `confirmPayment` hanya memeriksa `payment.status === 'PAID'`, sehingga pesanan yang sudah `REJECTED` atau `CANCELLED` masih dapat dikonfirmasi ulang oleh client.
  3. `updateOrderStatus` tidak memvalidasi alur transisi status pesanan (misal: `COMPLETED` dapat dikembalikan ke `WAITING_PAYMENT`).
- **Perbaikan (*Fix*):**
  1. Menambahkan pengecekan kepemilikan (`req.user.role !== 'SELLER' && order.userId !== req.user.id -> 403`) di `getOrderById` dan `confirmPayment`.
  2. Menolak konfirmasi pembayaran pada status `REJECTED` / `CANCELLED` (`400 Bad Request`).
  3. Menambahkan fungsi `isValidOrderTransition()` pada `backend/src/services/order.service.ts` dan menerapkannya pada `updateOrderStatus` (termasuk sinkronisasi status `queue` saat dibatalkan).

### 🐛 Bug #14: Duplikasi Nomor Antrean Setelah Penghapusan Pesanan (`payment.controller.ts`, `frontend/src/services/api.ts`)
- **Temuan (*Finding*):**
  Penomoran antrean menggunakan `await tx.queue.count() + 1` (dan `orders.filter(o => o.queue).length + 1` di fallback lokal). Jika penjual menghapus antrean `A-002` saat `A-003` sudah ada, `count()` turun menjadi `2`, sehingga pesanan berikutnya diberi nomor duplikat `A-003`.
- **Perbaikan (*Fix*):**
  Menambahkan fungsi `getNextQueueSequence(existingQueueNumbers)` di `backend/src/services/queue.service.ts` yang mengambil angka urut maksimum yang ada lalu menambah `1`. Diterapkan juga di fallback lokal `api.ts`.

### 🐛 Bug #15: Validasi Kategori Update Menu, Input Angka/Boolean Menu & Password Spasi Murni (`menu.controller.ts`, `auth.service.ts`, `SellerAuthModal.tsx`)
- **Temuan (*Finding*):**
  1. `updateMenu` menerima kategori sembarang tanpa memvalidasi terhadap kategori terdaftar (`validateMenuData`), sementara `createMenu` menggunakan `Boolean("false")` yang mengevaluasi string `"false"` menjadi `true` dan `parseInt("1000abc")` tanpa menolak karakter non-angka.
  2. `isValidPassword` (`auth.service.ts`) dan `SellerAuthModal.tsx` meloloskan password yang hanya berisi spasi kosong (`'      '`).
- **Perbaikan (*Fix*):**
  1. `menu.controller.ts`: validasi bilangan bulat ketat (`Number.isInteger`), parsing boolean string yang akurat, dan validasi `category` pada `updateMenu` serta pengecekan `404` sebelum update.
  2. `auth.service.ts` & `SellerAuthModal.tsx`: menggunakan `.trim().length` untuk menolak password spasi murni.

### 🐛 Bug #16: Rute `/history` Mati, Stale Closure Polling Antrean & Error 4xx Tertelan Fallback (`App.tsx`, `QueueStatusPage.tsx`, `api.ts`)
- **Temuan (*Finding*):**
  1. Komponen `OrderHistoryPage.tsx` sudah tersedia tetapi belum dihubungkan ke `App.tsx` (`/history` selalu diarahkan ke tab `queue`).
  2. `QueueStatusPage.tsx` mengalami *stale closure* pada `setInterval` sehingga polling terus memanggil list orders saat order dimulai dari `null`, `state` order tidak tersinkron saat prop `currentOrder` berubah, dan pesanan `CANCELLED` tampil sebagai tahap 0 ("Menunggu Pembayaran").
  3. `frontend/src/services/api.ts` menelan error validasi HTTP `4xx` (seperti stok menu habis / kategori tidak valid) dan mengeksekusi fallback `localStorage` palsu.
- **Perbaikan (*Fix*):**
  1. Menghubungkan `OrderHistoryPage` pada `App.tsx` (`/history`).
  2. Memperbaiki `QueueStatusPage.tsx` menggunakan `useRef` + sinkronisasi prop `currentOrder` dan menampilkan panel khusus jika status `CANCELLED`.
  3. Menambahkan `ClientApiError` & `throwIfClientError()` pada `api.ts` agar error validasi `4xx` dari server langsung dilaporkan ke UI, sementara fallback `localStorage` hanya berjalan saat server tidak terjangkau (*network/5xx*).

---

## 2. Small Features Added (Penambahan Fitur Kecil Bernilai Tambah)

1. **Fitur #1: Navigasi & Filter Riwayat Pesanan Mahasiswa (`Navbar.tsx`, `OrderHistoryPage.tsx`, `App.tsx`)**
   - Menambahkan tab **"Riwayat"** di Navbar (Desktop & Mobile).
   - Menambahkan filter status (`Semua`, `Aktif`, `Selesai`, `Dibatalkan`), tombol muat ulang (*Segarkan*), serta tombol aksi kontekstual (**Bayar QRIS** untuk `WAITING_PAYMENT` atau **Pantau Antrean** untuk pesanan aktif).

2. **Fitur #2: Estimasi Waktu Tunggu Antrean Real-Time (`queue.service.ts`, `queue.controller.ts`, `QueueStatusPage.tsx`)**
   - Menambahkan fungsi `estimateQueueWaitMinutes(waitingCount, inProgressCount)` di backend dan menyertakan field `estimatedWaitMinutes` pada endpoint `GET /api/queue` serta menampilkannya di kartu *Papan Pemanggil Konter* (`QueueStatusPage.tsx`).

3. **Fitur #3: Pencarian Pesanan & Ringkasan Penjualan pada Dashboard Penjual (`SellerDashboardPage.tsx`)**
   - Menambahkan 3 kartu statistik ringkas (**Pendapatan Terverifikasi**, **Antrean Aktif Dapur**, **Pesanan Selesai**).
   - Menambahkan kolom **Search** real-time berdasarkan nama pemesan, nomor order (`ORD-...`), atau nomor antrean (`A-...`).

---

## 3. Verifikasi Pengujian & Build

- **Unit Tests (`backend/tests/`):** Ditambahkan unit test baru untuk validasi password non-spasi (`auth.test.ts`), validasi transisi status pesanan (`order.test.ts`), penomoran antrean anti-duplikat & estimasi waktu tunggu (`queue.test.ts`).
- **Build Verification:** `npm run build` (Backend TypeScript `tsc` + Frontend `tsc && vite build`).
