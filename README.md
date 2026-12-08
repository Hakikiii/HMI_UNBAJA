# HMI Komisariat Unbaja

Public site menggunakan HTML/CSS/JavaScript; API administrasi berjalan sebagai Vercel Functions (Node.js). Backend memakai Supabase Auth Admin, PostgreSQL, dan RLS. Jangan membuka HTML lewat `file://`; jalankan server lokal.

## Persiapan database

1. Supabase SQL Editor: jalankan `supabase/schema.sql` lebih dulu.
2. Jalankan `supabase/rbac.sql`. Migration ini idempotent untuk tabel/kolom/index/policy yang dikelola proyek dan tidak menghapus profil pengguna.
3. Pastikan kedua query berakhir tanpa error sebelum menjalankan API.

RBAC migration memakai tabel `profiles` yang dibuat oleh `schema.sql`, menambah kolom yang belum tersedia, serta membuat `permissions`, `role_permissions`, `user_invitations`, dan `activity_logs`. Role awal yang sudah ada tetap dipertahankan; role `admin_content` ditambahkan tanpa menghapus `admin_konten`. Migration menetapkan `admin_content` hanya pada `dashboard.view` dan permission `news.*` yang disediakan. Permission awal ditambahkan dengan `ON CONFLICT DO NOTHING`.

## Bootstrap Super Admin pertama

1. Buat akun awal di Supabase Authentication → Users.
2. Jalankan SQL bootstrap yang sudah disediakan di bawah setelah migration:

```sql
insert into public.user_roles (user_id, role_id)
select 'GANTI-DENGAN-UUID-AKUN'::uuid, id
from public.roles
where name = 'super_admin';
```

3. Karena permission Super Admin dapat sudah diseed sebelum user role bootstrap, user pertama mendapat semua permission dari seed `rbac.sql`.
4. Login melalui `/admin/`. Setelah akun Super Admin pertama ada, pengelolaan biasa dilakukan melalui dashboard; jangan sediakan endpoint publik untuk bootstrap.

## Environment server

Set environment variables pada Vercel Project Settings dan `.env.local` lokal:

```text
SUPABASE_URL=https://PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=SUPABASE_PUBLISHABLE_OR_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=SERVER_ONLY_SERVICE_ROLE_KEY
```

`SUPABASE_SERVICE_ROLE_KEY` hanya untuk server Functions. Jangan gunakan awalan `NEXT_PUBLIC_`, jangan commit `.env.local`, dan jangan pernah mengirim key ini ke browser. File `supabase-config.js` hanya berisi URL dan publishable key.

## Menjalankan aplikasi dan tes

- Install dependencies: `npm install`
- Jalankan fungsi/server lokal: `npm run dev`
- Jalankan tes: `npm test`
- Periksa sintaks: `node --check api/admin/users.js` dan perintah sejenis untuk handler lain.
- Sajikan situs lewat Vercel dev atau server yang mengirim request `/api/*` ke Functions.

## Pengguna dan role

- `/admin/pengguna`: tab Pengguna (akun Auth aktual) dan Undangan (catatan invitation terpisah), pencarian/filter/pagination, detail, pengaturan role/status, undangan, retry/cancel, dan rekonsiliasi email terkonfirmasi.
- `GET /api/admin/users`: hanya Auth users; profil dan roles di-join server-side.
- `GET /api/admin/invitations`: hanya rows `user_invitations`, dengan role relation dan status efektif berdasarkan Supabase Auth confirmation.
- `POST /api/admin/reconcile-invitation`: rekonsiliasi server-side setelah konfirmasi; GET tidak memutasi data.
- API invitation memerlukan `invitations.view` atau `invitations.manage`; API user memeriksa permission `users.*`.
- `/admin/roles`: role dinamis non-Super Admin, jumlah pengguna, daftar permission, dan pengaturan hak akses. Perubahan role/permission harus dilakukan Super Admin dan tercatat di audit log.
- `/admin/security/super-admins`: promosi/pencabutan role Super Admin terpisah dari Users API; memerlukan password ulang, hanya untuk akun aktif, dan SQL transaction mencegah pencabutan Super Admin aktif terakhir.
- `/admin/audit`: riwayat aktivitas. Akses divalidasi server-side.

Tab Undangan membaca tabel `user_invitations`; tab Pengguna hanya membaca akun yang benar-benar ada di Supabase Auth. Undangan baru memiliki profil `pending` tanpa role akses dan berstatus `sent` setelah email undangan berhasil dikirim. Setelah penerima mengonfirmasi email, pengguna berizin menjalankan **Sinkronkan akun**. Server membaca `email_confirmed_at` dari Auth, lalu transaction `complete_user_invitation` memvalidasi email/role/undangan, mengaktifkan profil, UPSERT hanya role yang tersimpan pada undangan, menetapkan `accepted_at` satu kali, dan menulis audit. GET Users/Invitations menghitung status efektif tanpa memutasi database; rekonsiliasi dilakukan lewat POST endpoint terpisah.

Jika kirim undangan gagal, status menjadi `failed`; endpoint menghapus Auth account yang dibuat dalam proses bila gagal menyimpan profil/role. Email undangan memiliki unique constraint; retry failed memakai row yang sama. Jika email sudah mempunyai akun Auth, endpoint menolak duplikasi dan operator harus mengelola akun tersebut, bukan mengirim undangan baru.

Super Admin role tidak dapat dipilih dalam form undangan atau Users API. Perubahan role privileged hanya melalui endpoint security terpisah dan bukan mekanisme bootstrap awal.

## Batas pengujian dan layanan

Tes otomatis perlu dijalankan pada konfigurasi Supabase/Vercel staging untuk membuktikan Auth email delivery, RLS, role, dan transaction RPC. SQL belum dijalankan terhadap proyek live oleh tooling ini. Rate limiting berbasis IP/CAPTCHA untuk form publik belum tersedia. Kunci layanan email dan redirect URL perlu dikonfigurasi pada Supabase Auth.
