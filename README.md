# HMI Komisariat Unbaja

Situs publik menggunakan HTML, CSS, dan JavaScript tanpa proses build. Database menggunakan Supabase PostgreSQL, Supabase Auth, dan Row Level Security.

## Menjalankan lokal

Gunakan server web statis dari folder proyek, misalnya Live Server. Jangan membuka `index.html` lewat `file://` karena browser dapat memblokir permintaan Supabase.

Konfigurasi proyek dan publishable key berada di `supabase-config.js`. Publishable key memang digunakan di browser; jangan pernah menaruh secret/service-role key di sana.

## Menyiapkan database dan akun pengurus pertama

1. Di Supabase Dashboard, buka SQL Editor dan jalankan `supabase/schema.sql`.
2. Buat akun pengurus pertama melalui Authentication → Users → Add user. Matikan pendaftaran publik bila tidak dibutuhkan.
3. Salin UUID akun tersebut, lalu jalankan SQL berikut di SQL Editor:

```sql
insert into public.user_roles (user_id, role_id)
select 'GANTI-DENGAN-UUID-AKUN'::uuid, id
from public.roles
where name = 'super_admin';
```

4. Login melalui `/admin/`.

Jangan menetapkan role berdasarkan form atau metadata yang dapat dikendalikan pengguna. Role dikelola lewat database oleh administrator tepercaya.

## Batas implementasi saat ini

Tersedia pembacaan berita/agenda publik, dashboard awal untuk login dan membuat draft, serta formulir minat bergabung dengan antrean review pengurus. Email pendaftaran dibatasi unik, tetapi rate limiting berbasis IP dan CAPTCHA belum tersedia. Persetujuan minat bukan otomatis status kader. Belum tersedia editor/update/delete, publikasi draft, pendaftaran kegiatan, halaman publik detail, portal kader, pengelolaan anggota, dokumen, keuangan, galeri, notifikasi, penyimpanan file, dan audit log. SQL mencakup role, profil, berita, agenda, dan minat bergabung; jalankan serta uji di proyek Supabase sebelum dipakai.
