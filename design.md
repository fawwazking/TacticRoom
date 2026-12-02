# TacticRoom — Desain UI/UX

Versi **v2**, 1 Desember 2026. Dokumentasi ini menjadi acuan implementasi UI/UX TacticRoom berdasarkan [PRD](prd.md), desain FigCraft, dan improvisasi interaksi terakhir. Desain mencakup MVP serta konsep playback P1 yang dipisahkan dari syarat rilis MVP.

Skill desain yang digunakan: **UI/UX Pro Max**. Arah visual: workspace sepak bola dengan navigasi hijau gelap, latar terang, aksen lime, dan lapangan sebagai fokus interaksi.

## 1. File acuan

Semua tautan berikut relatif terhadap folder project `C:\ProjectWas\TacticRoom`.

| File | Kegunaan |
| --- | --- |
| [prd.md](prd.md) | Kebutuhan produk, scope, role, dan acceptance criteria |
| [TacticRoom.figcraft](design/TacticRoom.figcraft) | Sumber desain native yang dapat diedit |
| [Galeri desain](design/index.html) | Seluruh preview layar dan state |
| [Preview gerak](design/motion-preview.html) | Demonstrasi interaksi lokal tanpa backend |
| [design-spec.json](design/design-spec.json) | Daftar layar, token, breakpoint, dan catatan implementasi |
| [motion-spec.json](design/motion-spec.json) | Cakupan animasi, durasi, dan hasil pemeriksaan |
| [Arsip versi pertama](design/archive/v1/TacticRoom.figcraft) | Referensi desain sebelum improvisasi |

Prototype FigCraft menghubungkan state contoh. Preview gerak memperagakan drag, pergantian formasi, undo, feedback simpan, pembaruan viewer, dan playback. Keduanya belum merupakan aplikasi full-stack dengan autentikasi, API, WebSocket, dan database.

## 2. Prinsip pengalaman pengguna

1. **Lapangan menjadi fokus.** Kontrol mendukung pekerjaan menyusun strategi dan tidak menutupi pemain.
2. **Panel mengikuti konteks.** Informasi taktik dan pengaturan pemain dipisahkan melalui tab Taktik dan Pemain.
3. **Perubahan mudah diikuti.** Penanda pemain, daftar skuad, dan detail posisi menunjukkan pilihan yang sama.
4. **Status data eksplisit.** Draf, Dibagikan, Menyimpan, Tersimpan, dan Terputus disampaikan dengan teks.
5. **Gerakan menjelaskan perubahan.** Animasi memperlihatkan perpindahan posisi dan pergantian keadaan tanpa menunda input.
6. **User memiliki kendali.** Tersedia konfirmasi, undo, input koordinat, tombol arah, serta gerakan minimal.

Data contoh menggunakan Garuda Muda FC dan pemain fiktif. Miniatur taktik harus menggambarkan susunan masing-masing strategi, bukan menggunakan satu gambar formasi untuk seluruh kartu.

## 3. Role dan visibilitas

| Pengguna | Tampilan dan aksi |
| --- | --- |
| Pelatih pemilik tim | Membuat dan mengedit taktik, menyimpan, membagikan, mengelola anggota, dan berdiskusi |
| Pemain anggota | Melihat taktik yang dibagikan, mengikuti pembaruan, dan mengirim komentar |
| Pengunjung | Masuk, daftar, atau melanjutkan penerimaan undangan setelah autentikasi |

- Draf hanya terlihat oleh pelatih.
- Taktik Dibagikan dapat dilihat dan dikomentari anggota tim.
- Status Draf/Dibagikan tetap dipertahankan saat berganti tab atau memilih pemain.
- Viewer pemain berlabel **Lihat saja** dan tidak memiliki kontrol edit.
- Pada MVP, satu pelatih mengedit. Pemain menerima pembaruan setelah perubahan disahkan.
- Backend wajib memeriksa izin HTTP dan WebSocket; menyembunyikan tombol bukan mekanisme otorisasi.

## 4. Struktur desain

File FigCraft memuat **46 frame dalam 5 halaman**. Jumlah frame mencakup layar utama, dialog, keadaan sistem, dokumentasi visual, serta contoh motion dan playback.

| Halaman FigCraft | Isi |
| --- | --- |
| 00 · Foundations | Warna, tipografi, komponen, design system, dan alur pengguna |
| 01 · Desktop | Masuk, daftar, onboarding tim, dashboard, pustaka, editor, viewer, anggota, dan undangan |
| 02 · Dialogs & states | Berbagi, undangan, konfirmasi, konflik, error, loading, dan empty state |
| 03 · Mobile | Dashboard pemain, instruksi, diskusi, dan penerimaan undangan |
| 04 · Motion & playback P1 | Seleksi, perpindahan, simpan, formasi, pembaruan viewer, serta konsep playback |

### Alur pelatih

Masuk/daftar → buat tim → dashboard awal → buat taktik → pilih formasi → susun pemain → simpan → bagikan → undang pemain → diskusi.

### Alur pemain

Buka undangan → masuk/daftar → gabung tim → dashboard → buka taktik Dibagikan → baca instruksi → ikuti perubahan → komentar.

### Alur penyuntingan

Pilih penanda atau nama pemain → tab Pemain → ubah posisi melalui drag, X/Y, atau tombol arah → status Belum tersimpan → Simpan → Menyimpan → Tersimpan.

## 5. Design system

### Warna

| Token | Nilai | Pemakaian |
| --- | --- | --- |
| Canvas | `#F5F6F0` | Latar workspace |
| Surface | `#FFFFFF` | Panel, input, dialog, dan kartu |
| Sidebar | `#102A20` | Navigasi dan area identitas tim |
| Accent | `#D5F478` | Aksi utama dan penanda pemain |
| Text | `#172B22` | Teks utama |
| Muted | `#5C6D63` | Metadata dan teks pendukung |
| Pitch | `#245D43` | Lapangan |
| Danger | `#A32F34` | Aksi destruktif dan error |

Gunakan token semantik saat implementasi React/Tailwind. Status sukses, peringatan, dan error harus disertai teks atau simbol yang relevan.

### Tipografi dan ukuran

- Font utama: **Inter**.
- Isi utama dan body mobile: **16 px**.
- Label kontrol: **14 px**.
- Metadata: **12 px**.
- Heading memakai hierarki ukuran yang jelas; weight normal 400, label 500–600, dan heading umumnya 600.
- Skala spacing: **4, 8, 12, 16, 24, 32, 48 px**.
- Radius utama: **8, 12, 16 px**.
- Tinggi kontrol utama: minimum **44 px**.

### Komponen yang dapat dipakai ulang

Button dengan state Default/Hover/Focus/Disabled dan tone aksi; input dengan state Default/Focus/Error; badge status; avatar; sidebar; kartu taktik dengan variasi strategi; roster pemain; penanda pemain; tab editor; baris anggota; dan komentar desktop/mobile.

## 6. Layout dan responsif

### Workspace desktop

Acuan desain desktop menggunakan lebar **1440 px**, sidebar **216 px**, dan gutter konten **32 px**. Dashboard menampilkan taktik terakhir, ringkasan anggota, kartu strategi, dan aktivitas. Pustaka menambahkan pencarian serta filter Draf/Dibagikan.

Kartu memuat miniatur strategi, judul, status, formasi, waktu pembaruan, dan aksi membuka taktik. Contoh strategi mencakup build up, pressing tinggi, bertahan rapat 4-4-2, transisi, tendangan sudut, dan keluar dari pressing.

### Editor taktik

Acuan editor berukuran **1440 × 1000 px** dengan header **88 px**, roster kiri **224 px**, dan panel konteks kanan **360 px**. Lapangan utama berukuran **808 × 504 px**.

- Header: kembali ke pustaka, judul, status visibilitas, presence, Simpan, dan Bagikan/Akses tim.
- Roster: nomor, nama, posisi, dan highlight pemain terpilih.
- Toolbar: Pilih, Panah, Urungkan, dan preset formasi.
- Lapangan: penanda pemain, ring seleksi, serta arah umpan.
- Footer lapangan: status simpan dan petunjuk interaksi ringkas.
- Panel Taktik: judul, fase permainan, dan instruksi.
- Panel Pemain: identitas, nomor, nama penanda, X/Y, dan tombol arah.

### Mobile dan tablet

Acuan mobile menggunakan lebar **390 px**, gutter **24 px**, dan body **16 px**. Dashboard mempunyai navigasi ringkas. Viewer menempatkan Instruksi dan Diskusi sebagai tab di bawah lapangan.

Editor penuh ditujukan untuk lebar **1024 px ke atas**. Di bawahnya, sediakan viewer dan penjelasan untuk membuka editor pada layar lebih lebar. Kartu berubah dari tiga kolom menjadi dua pada tablet dan satu pada mobile. Composer dan navigasi tetap harus menyediakan ruang agar konten serta fokus keyboard tidak tertutup.

## 7. Aturan interaksi MVP

### Seleksi dan posisi pemain

- Klik penanda atau roster untuk memilih pemain.
- Pilihan memperbarui ring di lapangan, highlight roster, dan tab Pemain.
- Nomor dan identitas pemain tetap sama ketika formasi berubah.
- Posisi disimpan sebagai koordinat relatif **0–100**, bukan piksel viewport.
- Drag mengikuti pointer secara langsung; batas lapangan mencegah penanda keluar area.
- X/Y dan tombol arah menyediakan alternatif drag. Operasi keyboard harus menghasilkan data yang sama.

### Pergantian formasi

Pemilihan preset baru membuka konfirmasi jika susunan akan berubah. Jelaskan bahwa posisi 11 pemain mengikuti preset, sementara judul dan instruksi dipertahankan. Setelah konfirmasi, pemain bergerak menuju susunan baru. Urungkan mengembalikan susunan sebelumnya.

### Penyimpanan dan pembagian akses

Tampilkan Belum tersimpan setelah perubahan lokal. Menyimpan menunjukkan operasi yang belum selesai. Tersimpan baru muncul setelah konfirmasi server. Bagikan menunggu penyimpanan berhasil dan menjelaskan siapa yang mendapat akses.

Konfirmasi berbagi memberi anggota tim hak melihat dan berkomentar. Berbagi tidak membuat taktik menjadi publik.

### Pembaruan viewer

Pemain yang berubah posisinya bergerak menuju koordinat terbaru. Highlight singkat dan pesan seperti “Rizky dipindahkan pelatih” membantu viewer mengenali perubahan. Setelah highlight selesai, posisi terbaru tetap ditampilkan.

Ketika tersambung kembali, viewer mengambil snapshot terbaru dan urutan versi yang sah.

### Diskusi dan anggota

Komentar menampilkan penulis, waktu, dan isi. Maksimal isi mengikuti PRD, yaitu 1.000 karakter. Keadaan Mengirim/Gagal harus menyediakan pemulihan, dan retry tidak membuat komentar duplikat.

Undangan berlaku 7 hari dan sekali pakai. Cabut undangan serta Hapus pemain menggunakan konfirmasi dengan nama sasaran. Menghapus pemain mencabut aksesnya ke taktik dan diskusi.

## 8. Motion design

Durasi berikut merupakan acuan desain, bukan jaminan waktu respons backend.

| Interaksi | Acuan waktu | Perilaku |
| --- | --- | --- |
| Seleksi pemain | 120 ms | Ring dan penekanan visual muncul halus |
| Hover tombol | 120 ms | Warna berubah tanpa menggeser layout |
| Perpindahan panel | 180 ms | Konteks berpindah dengan transisi singkat |
| Pergantian formasi | 500 ms | Penanda bergerak dengan identitas yang tetap |
| Pembaruan viewer | 180 ms | Posisi bergerak ke data terbaru |
| Highlight pembaruan | 1.800 ms | Pesan dan ring muncul sementara, lalu hilang |
| Contoh proses simpan | 650 ms pada demo | Simulasi Menyimpan → Tersimpan |
| Gerakan playback P1 | 700 ms | Pemain dan bola bergerak antarlangkah |

**650 ms pada contoh simpan hanya simulasi preview.** Aplikasi mengikuti hasil request yang sebenarnya dan tidak perlu menambahkan waktu tunggu buatan.

- Drag tidak memakai delay transisi selama pointer bergerak.
- Transisi baru menggantikan gerakan yang masih berlangsung.
- Gunakan transform/opacity untuk gerakan; hindari perubahan layout setiap frame.
- State data dan izin diperbarui secara eksplisit, tidak bergantung pada `animationend`.
- Hormati `prefers-reduced-motion` dan sediakan gerakan minimal.
- Pada gerakan minimal, perpindahan panjang dapat diganti perubahan instan atau crossfade singkat.
- Hindari animasi dekoratif berulang yang mengambil perhatian dari lapangan.

## 9. Playback sebagai konsep P1

Playback berada setelah MVP stabil. Fitur ini bukan syarat rilis pertama.

Contoh skenario:

1. Bek menguasai bola untuk menarik lawan ke sisi kanan.
2. Rizky turun menerima umpan.
3. Yoga melebar dan menerima umpan diagonal.

Kontrol yang dirancang meliputi Putar, Jeda, langkah sebelumnya/berikutnya, penanda langkah aktif, dan putar ulang. Preview gerak juga menyediakan pilihan tempo 0,75×, 1×, dan 1,5×. Bola diletakkan di dekat penanda agar nomor pemain tetap terbaca.

Playback dimulai oleh user. User dapat menghentikan atau memeriksa langkah tertentu. Preferensi gerakan minimal tetap berlaku.

## 10. Keadaan sistem dan pemulihan

| Keadaan | Pesan atau informasi | Aksi |
| --- | --- | --- |
| Tim baru | Belum ada taktik, dengan penjelasan singkat | Buat taktik pertama |
| Memuat | Skeleton sesuai struktur kartu | Tunggu hasil request |
| Belum tersimpan | Perubahan lokal belum disahkan | Simpan atau Urungkan |
| Menyimpan | Operasi sedang berjalan | Tunggu; Bagikan dinonaktifkan |
| Gagal simpan | Perubahan lokal tetap tersedia | Coba lagi |
| Koneksi terputus | Snapshot terakhir dan waktu pembaruan | Sambungkan lagi |
| Konflik versi | Versi server lebih baru; perubahan lokal dijaga | Muat versi terbaru atau salin catatan lokal |
| Undangan berakhir | Sudah dipakai, dicabut, atau kedaluwarsa | Minta tautan baru |
| Form tidak valid | Error dekat field; data tetap tersedia | Perbaiki dan coba lagi |
| Hapus/cabut | Sasaran dan akibat tindakan disebut jelas | Konfirmasi atau Batal |

## 11. Aksesibilitas dan implementasi

- Gunakan elemen button, input, dan dialog yang semantik.
- Sediakan label terlihat dan nama aksesibel untuk kontrol ikon.
- Fokus keyboard terlihat, tidak tertutup panel, dan mengikuti urutan visual.
- Dialog mendukung Escape, mengelola fokus, dan mengembalikannya ke pemicu.
- Tab mengumumkan pilihan aktif dan menyediakan navigasi keyboard.
- Status penting diumumkan melalui live region secukupnya; jangan mengumumkan setiap frame drag.
- Status tidak bergantung pada warna saja.
- Password manager dan paste tetap didukung.
- Uji pada layar kecil, zoom teks, keyboard, serta preferensi gerakan minimal.

React + TypeScript + Tailwind mengikuti pilihan dalam PRD. Pisahkan state interaksi lokal, state data server, dan status koneksi. Lapangan dapat menggunakan SVG; posisi relatif menjadi sumber data yang sama untuk drag, input, dan render viewer.

## 12. Pemeriksaan yang sudah dilakukan

- Audit terarah FigCraft untuk kontras dan ukuran minimum teks lolos.
- Font Inter tersedia; tidak ditemukan font hilang pada pemeriksaan.
- Pemeriksaan terhadap 130 koneksi prototipe tidak menemukan target yang hilang.
- Pemeriksaan batas frame tidak menemukan teks keluar dari frame.
- Sintaks JavaScript dan referensi ID elemen preview gerak telah diperiksa.
- Interaksi HTML belum diuji langsung di browser karena pembukaan file lokal diblokir kebijakan browser preview.

Pemeriksaan di atas berlaku pada artefak desain dan preview. Pengujian otorisasi, persistensi, WebSocket, perilaku browser, serta aksesibilitas runtime mengikuti tahap implementasi dan pengujian pada PRD.

## 13. Acuan visual

- [Editor dengan pemain terpilih](design/previews/motion/29%20%C2%B7%20Pemain%20dipilih.png)
- [Pustaka dengan strategi yang berbeda](design/previews/desktop/06%20%C2%B7%20Pustaka%20taktik.png)
- [Viewer menerima pembaruan](design/previews/motion/35%20%C2%B7%20Viewer%20menerima%20pembaruan.png)
- [Konsep playback P1](design/previews/motion/P1%20%C2%B7%20Playback%20aktif%202.png)
- [Viewer mobile](design/previews/mobile/23%20%C2%B7%20Mobile%20instruksi.png)

