# Product Defense

## Kasus 1: Distribusi & Logistik (Gray-Market Diversion)

### Masalah dan tujuan bisnis

Distributor memperoleh alokasi dan harga khusus untuk wilayah tertentu, tetapi produk dapat dijual kembali di marketplace wilayah lain dengan harga lebih rendah. Dampaknya adalah konflik antarmitra, kebocoran manfaat subsidi, dan berkurangnya kepercayaan terhadap kebijakan distribusi.

Tujuan solusi adalah menelusuri asal alokasi produk dan mempersempit titik kebocoran melalui data digital, tanpa inspeksi fisik manual rutin atas seluruh unit. Sistem harus membedakan asal barang yang dapat ditelusuri dari pelanggaran distributor yang benar-benar terkonfirmasi.

### Keputusan utama: identitas unit, agregasi kemasan, dan riwayat perpindahan

Setiap unit memiliki serial unik pada QR hologram. Serialisasi memberi identitas pada unit; agregasi mencatat unit tersebut berada di karton dan pallet mana.

```text
Batch B001
└── Pallet P001
    ├── Karton K001
    │   ├── Unit U001
    │   ├── Unit U002
    │   └── ... sampai U012
    └── Karton K002
        ├── Unit U013
        └── ... sampai U024
```

Saat pallet dikirim, petugas cukup memindai kode pallet untuk mereferensikan seluruh isi yang sudah terdaftar. Sistem tidak perlu meminta pemindaian ulang setiap unit selama komposisi kemasan tidak berubah. Pemindaian tidak membuktikan isi fisik secara otomatis: hubungan kemasan harus dibentuk dan diperiksa dalam proses pengemasan yang terkendali.

Rancangan operasional mencatat peristiwa pengemasan, alokasi, pengiriman, penerimaan, dan penerusan ke mitra berikutnya. Setiap peristiwa menyimpan identitas kemasan/unit, asal, tujuan, waktu, pelaku, dan referensi dokumen pengiriman. Peristiwa penerimaan dikonfirmasi pihak penerima agar catatan pengiriman tidak dianggap otomatis membuktikan barang sudah diterima.

Jika pallet dibongkar, karton dipindahkan, atau hanya sebagian unit diteruskan, perubahan agregasi harus dicatat sebelum pengiriman berikutnya. Riwayat hubungan lama dipertahankan untuk menjawab posisi produk pada waktu tertentu. Mengganti pemilik terakhir saja tidak cukup untuk investigasi.

### Contoh penelusuran

Pallet P001 dialokasikan untuk Distributor Surabaya A. Kemudian serial U001 muncul dalam laporan penjualan marketplace di Jakarta. Sistem menelusuri:

```text
U001 -> K001 -> P001 -> catatan pengiriman Distributor Surabaya A
Wilayah alokasi: Surabaya
Wilayah kemunculan yang dilaporkan: Jakarta
```

Hasil awalnya adalah asal alokasi teridentifikasi dan terdapat perbedaan wilayah. Hasil ini belum membuktikan bahwa Distributor A adalah pelaku penjualan lintas wilayah. Konsumen dapat membawa produk ke kota lain, atau outlet berikutnya dapat menjual ulang tanpa sepengetahuan distributor.

Jika terdapat bukti Distributor A meneruskan K001 ke Outlet B, investigasi dipersempit ke jalur tersebut. Jika pencatatan berhenti pada pengiriman distributor, sistem hanya dapat menunjukkan distributor asal alokasi; sistem tidak boleh mengarang penerimaan atau perpindahan setelahnya. Titik kebocoran dipersempit sampai perpindahan terakhir yang memiliki bukti, bukan selalu sampai pelaku akhir.

### Deteksi dan alur penanganan

1. Kumpulkan sinyal scan atau laporan yang membawa serial, waktu, wilayah, sumber lokasi, serta bukti seller/listing/harga bila tersedia. Lokasi yang dideklarasikan pengguna diperlakukan sebagai sinyal berkepercayaan terbatas.
2. Kelompokkan temuan berdasarkan distributor asal, pengiriman, karton, periode, dan serial unik. Banyak scan atas satu serial tidak dianggap banyak unit bocor. Serial kloning juga perlu diperiksa sebagai kemungkinan terpisah.
3. Prioritaskan pola berulang pada beberapa unit atau pengiriman. Bandingkan dengan jumlah unit teramati dan cakupan data; scan bersifat sukarela sehingga rasio mismatch bukan estimasi langsung persentase seluruh stok yang bocor.
4. Buka kasus berisi jalur alokasi, bukti perpindahan, wilayah kemunculan, dan informasi yang belum diketahui. Gunakan kategori indikasi penyimpangan, asal alokasi teridentifikasi, dan pelanggaran terkonfirmasi.
5. Tim distribusi memeriksa perpindahan resmi, retur, kesalahan data, dan bukti penjualan; kemudian meminta klarifikasi mitra pada jalur terakhir yang tercatat. Tidak ada sanksi otomatis hanya berdasarkan lokasi scan.
6. Jika pelanggaran terkonfirmasi, tim mengambil tindakan sesuai kebijakan kerja sama, misalnya evaluasi alokasi atau fasilitas harga khusus. Hasil investigasi dicatat untuk mengevaluasi ketepatan peringatan.

Dasar pelacakan adalah relasi serial dan logistik digital. Test-buy merupakan bukti tambahan untuk memperoleh serial atau memvalidasi listing tertentu, bukan prasyarat setiap investigasi. Jika hanya ada listing marketplace tanpa serial yang dapat dipercaya, sistem belum bisa menghubungkannya dengan unit tertentu. Solusi ini menghindari inspeksi manual rutin, tetapi tidak mengklaim semua investigasi dapat diselesaikan tanpa verifikasi tambahan.

### Trade-off dan alternatif

- **Agregasi dibanding scan setiap unit:** scan kemasan induk mempercepat operasi, tetapi memerlukan disiplin pencatatan saat kemasan dibongkar. Kesalahan agregasi dapat menghasilkan penelusuran yang keliru.
- **Visibilitas dibanding beban mitra:** pencatatan penerusan dan penerimaan mempersempit titik kebocoran, tetapi membutuhkan partisipasi distributor/outlet. Implementasi operasional dimulai dari pengiriman dan mitra berisiko tinggi; kedalaman pelacakan dinyatakan sesuai cakupan pencatatannya.
- **Investigasi dibanding sanksi otomatis:** pemeriksaan manusia lebih lambat, tetapi mengurangi risiko menghukum mitra karena perpindahan produk yang sah atau lokasi yang tidak akurat.
- **Identitas unit dibanding batch saja:** batch saja terlalu luas untuk membedakan jalur distributor. Serial per unit memberi ketelitian lebih tinggi dengan tambahan biaya label dan pengelolaan data.

### Metrik keberhasilan

| Metrik | Definisi dan penggunaan |
| --- | --- |
| Cakupan pelacakan | Unit temuan berserial valid yang berhasil dipetakan ke pengiriman dan mitra asal / seluruh unit temuan berserial valid. Laporkan juga temuan tanpa serial agar keterbatasan data tidak tersembunyi. |
| Kelengkapan perpindahan | Perpindahan yang memiliki bukti pengiriman dan penerimaan / perpindahan yang diwajibkan dicatat pada mitra pilot. Mengukur kedalaman bukti logistik. |
| Waktu investigasi | Median dan persentil ke-95 waktu dari laporan hingga asal alokasi teridentifikasi; waktu sampai keputusan kasus dilaporkan terpisah. |
| Ketepatan peringatan | Kasus peringatan yang terbukti merupakan penyimpangan / kasus peringatan yang sudah selesai diperiksa. Kasus yang belum selesai dilaporkan terpisah. |
| Dampak operasional | Jumlah kasus terkonfirmasi yang berulang pada mitra setelah tindakan, dipantau bersama volume distribusi dan cakupan pelaporan. |

Angka target ditetapkan setelah baseline pilot tersedia. Dokumen ini tidak mengklaim hasil bisnis atau target numerik yang belum diukur.

### Batas prototype dan pengembangan berikutnya

Prototype memiliki struktur batch-pallet-karton-unit, pencatatan penerimaan batch ke lokasi internal, pengiriman pallet ke distributor, riwayat status unit, endpoint trace serial, serta pencatatan test-buy.

Penerimaan oleh distributor, surat jalan lengkap, penerusan ke outlet, riwayat perubahan agregasi, dan pengelolaan kasus investigasi merupakan rancangan pengembangan berikutnya. Relasi agregasi prototype masih tetap; prototype tidak mendemonstrasikan pembongkaran dan pengemasan ulang.

Respons test-buy `REGION_MISMATCH` berarti wilayah temuan yang dilaporkan berbeda dari wilayah distributor asal alokasi. Hasil ini merupakan sinyal investigasi, bukan pelanggaran distributor yang terkonfirmasi. Command center menghitung `totalGeolocatedUnits` sebagai unit unik dengan minimal satu scan CONSUMER/TEST_BUY/AUDIT berwilayah bukan NULL/UNKNOWN, dan `mismatchedUnits` sebagai unit unik dengan minimal satu scan eligible yang berbeda dari wilayah distributor. Rasio memakai kedua hitungan unit tersebut; batas sampel minimum berlaku pada unit unik. Satu serial yang dipindai sepuluh kali tidak memenuhi sampel minimum lima unit. `regionMismatchTestBuys` menghitung event test-buy dengan hasil REGION_MISMATCH secara terpisah, bukan jumlah unit atau pelanggaran.


---


## Kasus 2: CRM & Loyalty (Poin Reward & Anti-Fraud Scan)

### Masalah dan tujuan bisnis

Reward dari QR luar kemasan berisiko diambil kasir atau pihak perantara sebelum produk diterima pembeli. Membatasi klaim sampai produk berstatus SOLD belum membuktikan bahwa pengklaim adalah pembeli: kasir bisa menyimpan foto QR dan mengklaim setelah checkout.

Tujuan solusi adalah memberikan poin kepada konsumen yang memiliki akses sah terhadap produk, mencegah multi-claim, dan mempertahankan proses klaim yang praktis di channel sendiri maupun retailer tanpa integrasi POS. Login atau OTP membuktikan akses ke akun, bukan kepemilikan produk.

### Keputusan utama: pisahkan pengecekan produk dan klaim reward

Rancangan target menggunakan dua kode yang terhubung ke unit yang sama:

| Kode | Penempatan | Fungsi |
| --- | --- | --- |
| QR identitas produk | Di luar kemasan | Mengecek identitas terdaftar dan indikasi anomali; pemindaian tidak menggunakan hak reward. |
| Kode klaim rahasia | Di balik segel atau bagian dalam kemasan | Bukti akses ke bagian kemasan yang tidak terbaca dari rak; digunakan untuk klaim reward satu kali. |

Kode rahasia dihasilkan secara acak, tidak diturunkan dari serial publik, dan disimpan sebagai hash di server. Proses pencetakan dan pengemasan harus mengontrol akses ke kode mentah, memastikan pasangan kode-unit benar, serta mencegah kode terlihat tanpa membuka segel. Hash di server tidak melindungi kebocoran yang terjadi pada proses pencetakan.

Bukti ini meningkatkan keyakinan kepemilikan, tetapi tidak membuktikan transaksi pembelian sah secara mutlak. Produk curian atau segel yang dibuka pihak lain tetap menjadi risiko.

### Alur operasional dan siklus poin

1. Sebelum membeli, konsumen dapat memindai QR luar untuk mengecek produk tanpa mengambil hak reward. Pengecekan ulang diperbolehkan dan tidak otomatis membuat poin.
2. Setelah membeli dan membuka kemasan, konsumen login ke akun loyalty lalu mengirim kode rahasia.
3. Sistem memvalidasi pasangan kode-unit, status penggunaan, dan sinyal risiko. Kandidat klaim berstatus menunggu verifikasi apabila bukti penjualan atau pemeriksaan tambahan masih diperlukan; belum ada poin yang dapat digunakan.
4. Klaim yang memenuhi syarat dikonfirmasi. Pencatatan klaim, penggunaan kode, dan penambahan poin ke ledger dilakukan dalam satu transaksi database. Satu unit hanya boleh memiliki satu klaim reward yang berhasil.
5. Pengiriman ulang klaim yang sama dari akun yang sama mengembalikan hasil sebelumnya tanpa poin tambahan. Akun lain tidak dapat mengambil kode yang sudah berhasil diklaim, dan respons tidak membocorkan identitas akun pengklaim.
6. Jika fraud kemudian terkonfirmasi atau terjadi retur yang menurut kebijakan membatalkan reward, koreksi dibuat sebagai entri pembalik pada ledger, bukan menghapus riwayat. Retur tidak otomatis membuat kode bekas dapat diklaim kembali. Penanganan poin yang sudah digunakan memerlukan pemeriksaan dan kebijakan operasional tersendiri.

### Perlakuan menurut channel

**Toko sendiri dan D2C:** cocokkan kode rahasia dengan catatan penjualan unit yang tersedia. Jika penjualan toko masih menunggu sinkronisasi offline, klaim disimpan sebagai menunggu verifikasi dan dievaluasi kembali setelah sinkronisasi. Konsumen diberi status yang jelas; klaim yang tidak terselesaikan masuk antrean bantuan. Implementasi target memerlukan kaitan serial dengan fulfillment D2C, yang belum tersedia pada prototype.

**Retail eksternal seperti Indomaret:** jangan mewajibkan perubahan status SOLD dari POS retailer jika integrasinya tidak tersedia. Unit yang sudah didistribusikan ke channel tersebut dapat dinilai berdasarkan kode tersembunyi dan risiko klaim. Klaim normal dapat dikonfirmasi tanpa data kasir realtime; klaim berisiko ditahan untuk pemeriksaan atau diminta bukti pembelian. Ini adalah penerimaan risiko residual secara sadar, bukan jaminan bahwa pemegang kode pasti pembeli sah.

Struk dipakai sebagai bukti tambahan ketika diperlukan. Meminta struk untuk semua klaim menambah beban konsumen dan tetap tidak sepenuhnya menghilangkan pemalsuan atau penggunaan ulang bukti.

### Anti-fraud dan penanganan kegagalan

- Terapkan constraint unik untuk klaim berhasil per unit, transaksi atomik untuk klaim dan ledger poin, serta idempotensi permintaan. Klaim paralel tidak boleh menghasilkan dua pemberian poin.
- Batasi percobaan kode salah dan otomatisasi massal. Jumlah klaim tidak wajar dari akun/perangkat menjadi sinyal pemeriksaan; perangkat atau lokasi bukan bukti tunggal pelanggaran.
- Kode salah tidak menghabiskan kode yang sah. Status menunggu verifikasi tidak memberi poin dan tidak boleh menahan hak konsumen tanpa jalur penyelesaian; percobaan klaim tidak dipercaya tidak boleh otomatis menjadi kepemilikan final.
- Pembeli yang menemukan kode sudah digunakan dapat mengajukan sengketa dengan bukti pembelian dan kondisi kemasan. Tim memeriksa riwayat sebelum melakukan koreksi; poin tidak langsung dipindahkan hanya karena ada laporan.
- Kode rahasia yang hilang atau tidak terbaca ditangani melalui bantuan dan bukti tambahan, tanpa menerbitkan ulang poin secara otomatis.

### Trade-off dan alternatif

Kode tersembunyi dipilih karena mengurangi klaim dari pemindaian rak sekaligus dapat digunakan tanpa integrasi kasir retailer. Konsekuensinya adalah biaya label/pencetakan, kontrol keamanan kemasan, dan kebutuhan konsumen membuka produk sebelum klaim. Bukti akses kemasan tetap tidak menghapus seluruh risiko pencurian atau kolusi.

Alternatif QR luar plus status SOLD lebih murah tetapi tidak mencegah kasir mendahului pembeli setelah transaksi. Akun/OTP saja tidak membuktikan kepemilikan. Integrasi seluruh POS memberikan bukti transaksi lebih kuat tetapi bukan asumsi yang layak untuk prototype ini. Pemeriksaan struk untuk semua pengguna menambah friksi; karena itu pemeriksaan tambahan difokuskan pada klaim berisiko.

### Metrik keberhasilan

| Metrik | Definisi dan penggunaan |
| --- | --- |
| Penyelesaian klaim | Klaim sah yang berhasil dikonfirmasi / klaim yang dinilai sah. Laporkan klaim menunggu dan kasus belum diputuskan secara terpisah. |
| Waktu menerima poin | Median dan persentil ke-95 dari pengajuan sampai poin tersedia, dipisahkan menurut channel dan jalur pemeriksaan. |
| Fraud terkonfirmasi | Klaim yang terbukti curang / klaim yang sudah diperiksa; laporkan jumlah dan nilai poin agar volume serta kerugian terlihat. Sampel pemeriksaan tidak otomatis mewakili seluruh klaim. |
| Kesalahan penahanan | Klaim yang ditahan tetapi kemudian dinyatakan sah / klaim tertahan yang sudah selesai diperiksa. |
| Sengketa kode terpakai | Jumlah sengketa per 1.000 pengajuan dan waktu penyelesaian, termasuk kasus pembeli sah yang kehilangan hak reward. |
| Pemberian poin ganda | Unit dengan lebih dari satu pemberian poin awal yang berhasil; target integritas adalah nol, di luar koreksi ledger yang sah. |

Baseline dan target bisnis ditetapkan melalui pilot. Angka hasil belum tersedia dan tidak diklaim sebagai pencapaian prototype.

### Kesesuaian dengan kode dan batas prototype

Pada prototype, POST /serials/verify masih menggabungkan pengecekan serial dengan pencatatan verifikasi konsumen pertama. Untuk unit SOLD tanpa anomali, request pertama mengubah status menjadi CONSUMER_VERIFIED dan mengembalikan AUTHENTIC serta loyaltyEligible: true. Request berikutnya menghasilkan ALREADY_VERIFIED; unit yang belum SOLD menghasilkan NOT_YET_SOLD. deviceId bersifat opsional dan bukan identitas pembeli yang terautentikasi.

Kode tersebut menunjukkan proteksi perubahan status sekali dan evaluasi anomali, tetapi belum membuktikan kepemilikan pembeli. loyaltyEligible adalah flag demo, bukan bukti kode rahasia tervalidasi dan bukan catatan bahwa poin telah diterbitkan. Risiko kasir mendahului pembeli setelah SOLD masih ada. Hasil AUTHENTIC juga bukan jaminan mutlak keaslian fisik karena serial dapat disalin.

Rancangan target di atas berbeda dari perilaku prototype saat ini. Kode rahasia, akun loyalty, klaim reward terpisah, status pending, ledger poin, pemeriksaan bukti pembelian, dan sengketa belum diimplementasikan. Aturan retail eksternal yang tidak bergantung pada SOLD juga belum didukung oleh endpoint sekarang. Pencatatan perbedaan ini membuat batas demonstrasi transparan, tetapi tidak menghilangkan gap implementasinya.

Sebelum pengembangan loyalty produksi, ubah kontrak agar cek produk tidak mengonsumsi hak reward, sediakan proses klaim terpisah, dan pisahkan status verifikasi produk dari status klaim reward. Selaraskan PRD, skema, API, dokumentasi arsitektur, dan tes secara bersamaan. Jika sudah ada data verifikasi, jangan mengubahnya otomatis menjadi klaim reward sah karena belum ada bukti pembeli.

Tes yang perlu ditambahkan saat rancangan target diimplementasikan mencakup scan publik tanpa efek reward, kode salah, kode sama diklaim paralel oleh dua akun, retry oleh akun sama, klaim menunggu sinkronisasi, klaim retailer tanpa integrasi POS, serta pembalikan poin yang tidak berulang. Skenario tersebut merupakan rencana validasi pengembangan, bukan hasil pengujian prototype.


---


## Kasus 3: Marketing (Leads-to-Purchase: Instagram ke Indomaret)

### Masalah dan tujuan bisnis

Perusahaan ingin mengetahui apakah belanja iklan Instagram/TikTok membantu penjualan produk di Indomaret, meskipun POS retailer tidak menyediakan integrasi API realtime. Klik iklan tidak sama dengan pembelian, dan kenaikan pengiriman distributor tidak otomatis berarti produk terjual kepada konsumen.

Tujuannya adalah menghasilkan dasar keputusan anggaran dengan dua jenis bukti yang dipisahkan: pembelian teramati yang terhubung dengan kampanye, dan estimasi tambahan penjualan akibat kampanye. Sistem tidak menjanjikan pencocokan seluruh transaksi retailer atau pembuktian paparan iklan setiap individu.

### Keputusan utama: atribusi first-party dan eksperimen wilayah

Gunakan landing page milik brand untuk menyimpan konteks kampanye, insentif klaim pascapembelian untuk memperoleh bukti transaksi, serta eksperimen wilayah untuk menguji dampak tambahan. Tidak diperlukan perubahan sistem kasir Indomaret untuk alur dasar ini.

Voucher pada rancangan awal adalah penawaran reward/rebate dari brand setelah pembelian tervalidasi, bukan diskon yang diasumsikan bisa dibaca kasir retailer. Diskon di kasir hanya menjadi opsi jika ada kerja sama retailer yang terkonfirmasi. Nilai reward, batas per akun, dan anggaran ditentukan sebelum pilot; perubahannya dicatat agar tidak mengacaukan evaluasi.

### Alur leads-to-purchase

1. Iklan mengarahkan konsumen ke landing page dengan campaignId, kanal, creative, dan waktu kunjungan. Server membuat token lead acak dan penawaran ber-ID unik dengan masa berlaku. Parameter URL tidak dianggap bukti paparan iklan yang tidak dapat dipalsukan.
2. Konsumen memilih menyimpan penawaran di akun brand. Penyimpanan konteks kampanye dan pengaitan akun dilakukan dengan pemberitahuan serta persetujuan yang sesuai. Pengunjung yang tidak memilih ikut tidak dipaksa menyerahkan lokasi atau identitas untuk sekadar membaca informasi produk.
3. Landing page menampilkan lokasi pembelian yang relevan berdasarkan wilayah pilihan pengguna; lokasi perangkat bersifat opsional. Geofencing membantu relevansi penawaran, bukan bukti kunjungan toko atau pembelian.
4. Setelah membeli, konsumen mengirim bukti pembelian Indomaret yang memuat toko/tanggal/item serta kode klaim tersembunyi dari Case 2. Pemeriksaan struk memvalidasi kecocokan produk, waktu, dan retailer. Struk dapat diproses batch/manual pada pilot; tidak diasumsikan ada akses transaksi retailer.
5. Sistem menghubungkan penawaran yang disimpan sebelum pembelian dengan klaim tervalidasi. Satu serial tidak menghasilkan beberapa konversi pembelian yang sama atau reward berulang. Struk bersama boleh memuat beberapa unit, tetapi setiap baris/kuantitas dan serial harus diperhitungkan agar satu bukti tidak dipakai melebihi jumlah pembelian.
6. Dashboard memisahkan lead, klaim masuk, klaim tervalidasi, transaksi/kuantitas teramati, dan klaim yang belum mempunyai bukti retailer. Hubungan ini disebut atribusi berbasis bukti yang tersedia, bukan kepastian bahwa iklan menyebabkan pembelian.

Untuk pilot, jendela hubungan lead-ke-pembelian diusulkan 14 hari, dengan pembelian terjadi setelah penawaran disimpan dan sebelum kedaluwarsa. Jika beberapa kampanye memenuhi syarat, gunakan penawaran terakhir yang disimpan sebelum pembelian sebagai aturan pelaporan utama; simpan riwayat lain untuk analisis. Ini adalah default uji, bukan angka dari assignment atau fakta performa bisnis. Catat klaim terlambat secara terpisah; jangan mengubah aturan di tengah eksperimen.

Tanpa struk atau data retailer, kode produk hanya memperkuat bukti akses ke produk; kode itu tidak membuktikan produk dibeli di Indomaret tertentu, pada tanggal tertentu, atau dengan harga tertentu. Klaim semacam ini boleh menjadi sinyal pendukung, tetapi tidak dimasukkan sebagai penjualan Indomaret terverifikasi. Jika kode tersembunyi belum tersedia, gunakan struk dengan pemeriksaan lebih ketat dan nyatakan tingkat keyakinan lebih rendah.

### Mengukur dampak tambahan kampanye

Atribusi dapat mencakup pembeli yang memang sudah ingin membeli. Karena itu lakukan pilot pada kelompok wilayah yang sebanding, dengan penetapan perlakuan/kontrol secara acak bila layak. Kelompok perlakuan menerima tambahan iklan; kontrol tidak menerima tambahan kampanye tersebut. Produk, harga, ketersediaan stok, penawaran klaim, dan mekanisme pengumpulan bukti sebisa mungkin dibuat sebanding. Eksperimen ini mengukur tambahan kampanye dibanding kondisi kontrol, bukan membuktikan setiap individu menonton iklan.

Sebelum mulai, tentukan wilayah, periode baseline, periode uji, ukuran dampak yang ingin dideteksi, kebutuhan sampel, dan aturan analisis bersama analis. Hindari wilayah bertetangga dengan perpindahan pembeli tinggi; pantau kontaminasi iklan, promo retailer, hari besar, dan stockout. Jangan menghentikan uji hanya saat angka tampak menguntungkan.

Urutan sumber hasil: (1) laporan sell-out retailer per wilayah/SKU/periode jika tersedia melalui kerja sama, walaupun batch; (2) panel toko/sampel struk tervalidasi dengan pengumpulan sebanding di kedua kelompok; (3) klaim pascapembelian sebagai hasil teramati yang cakupannya terbatas. Klaim loyalty tidak otomatis mewakili seluruh pembeli. Jika hanya klaim tersedia, hasil disebut perubahan klaim pembelian terverifikasi, bukan total sales lift retailer.

Estimasi awal dapat membandingkan perubahan rata-rata penjualan per toko per periode pada kelompok perlakuan dan kontrol setelah penyesuaian baseline. Laporkan ukuran sampel, cakupan toko, ketidakpastian, serta kesetaraan stok/promo. Selisih sebelum-sesudah tanpa kontrol hanya korelasi. Jika data atau sampel tidak memadai, simpulkan bukti belum cukup dan jangan memaksakan ROI.

Telemetri distribusi per rayon dipakai untuk melihat kemampuan memenuhi permintaan dan pola pendukung. Replenishment adalah pergerakan pasokan; penumpukan stok, perubahan jadwal kirim, retur, dan stockout dapat memengaruhinya. Jangan memasukkannya langsung sebagai transaksi konsumen.

Rujukan metode: [Google Research, Measuring Ad Effectiveness Using Geo Experiments](https://research.google/pubs/measuring-ad-effectiveness-using-geo-experiments/) menjelaskan penetapan wilayah ke kelompok perlakuan dan kontrol untuk pengukuran iklan. Alur klaim, insentif, dan default pilot di atas adalah usulan desain proyek ini, bukan temuan dari sumber tersebut.

### Trade-off dan penanganan risiko

Struk dan kode tersembunyi meningkatkan kualitas bukti tetapi menambah friksi, biaya pemeriksaan, dan bias partisipasi. Insentif dapat mengubah perilaku klaim dan pembelian; untuk mengisolasi efek tambahan iklan, kebijakan reward dan akses klaim harus sebanding antarwilayah. Jika itu tidak dapat dijaga, laporkan hasil sebagai efek paket kampanye dan insentif.

Token dapat dibagikan dan struk dapat dipakai ulang. Batasi penggunaan penawaran, deduplikasi bukti dan serial, audit sampel, serta tahan klaim berisiko. Jangan menyebut upaya ini menghilangkan fraud seluruhnya. Simpan data struk dan kontak seminimal mungkin, batasi akses, dan tetapkan masa retensi serta proses penghapusan sebelum pilot. Bukti mentah dan data konsumen tidak masuk repository publik.

### Metrik dan keputusan bisnis

| Metrik | Arti dan batas penggunaan |
| --- | --- |
| Konversi lead teramati | Lead unik dengan pembelian tervalidasi dalam jendela / lead unik peserta program. Bukan conversion rate seluruh orang yang melihat iklan. |
| Biaya per pembelian teratribusi | Biaya iklan, reward, dan pemeriksaan / pembelian tervalidasi yang terhubung ke kampanye. Bukan biaya akuisisi inkremental. |
| Cakupan pengukuran | Persentase toko/periode/SKU yang memiliki data hasil; untuk penjualan total yang tidak diketahui, jangan mengarang persentase cakupan konsumen. |
| Dampak inkremental | Selisih hasil perlakuan terhadap estimasi kondisi tanpa tambahan kampanye, dengan baseline, kontrol, dan ketidakpastian. Nama hasil mengikuti data: sell-out atau klaim terverifikasi. |
| Margin kontribusi inkremental | Tambahan unit terjual x margin kontribusi per unit, dikurangi tambahan iklan, reward, dan biaya operasi. Hanya dihitung jika estimasi unit terjual dan input biaya dapat dipercaya. |
| Guardrail | Stockout, klaim curang terkonfirmasi, waktu validasi, dan keluhan. Angka konversi tidak dinilai terpisah dari biaya dan kualitas bukti. |

Perluas kampanye jika bukti dampak dan margin mendukung serta guardrail terjaga; revisi jika friksi/bukti buruk; hentikan atau ulangi pengujian jika hasil tidak memadai. Tidak ada target performa atau hasil eksperimen yang diklaim sudah tercapai.

### Batas prototype

Case 3 adalah rancangan produk dan pengukuran, sesuai out-of-scope PRD. Landing page kampanye, identitas lead, penawaran, unggah/validasi struk, pengaitan kampanye, data sell-out retailer, dan eksperimen belum diimplementasikan. Kode serial/scan yang tersedia hanya bahan dasar identitas produk; lokasi scan dan command center tidak otomatis memberikan atribusi marketing.

Validasi rancangan berikutnya mencakup deduplikasi klaim, token setelah tanggal pembelian yang tidak boleh dihitung, jendela kedaluwarsa, beberapa kampanye, bukti non-Indomaret, struk berulang, serta pembuktian bahwa data distribusi tidak dilabeli sell-out. Pilot harus memeriksa apakah bukti dapat diperoleh dengan biaya dan partisipasi yang layak sebelum membangun otomatisasi besar.


---


## Kasus 4: POS Ownstore (Offline-First & Split-Brain Stok)

### Masalah dan keputusan bisnis

Saat toko offline, kasir menjual barang terakhir berdasarkan kondisi fisik, sementara server dapat menerima pesanan online karena belum menerima transaksi toko. Server tidak dapat menjamin stok global realtime yang sama jika dua pihak tetap boleh menjual unit yang sama saat komunikasi terputus.

Keputusan utama: pertahankan pencatatan penjualan toko secara lokal, kurangi kemungkinan perebutan stok melalui alokasi kanal, lalu rekonsiliasi konflik tanpa menagih atau memotong stok dua kali. Penjualan fisik yang sudah terjadi dicatat sebagai fakta operasional; klaim POS bukan otomatis bukti yang bebas dari fraud dan kesalahan.

### Pencegahan sebelum konflik

Rancangan target mengalokasikan persediaan toko ke kuota offline yang tidak ditawarkan ke online, idealnya menggunakan daftar serial atau jatah perangkat yang tidak tumpang tindih. Kasir offline hanya boleh menjual barang dalam alokasinya. Banyak kasir offline yang memakai snapshot stok sama juga dapat saling berebut; pembagian hak per perangkat diperlukan bila masing-masing tetap beroperasi tanpa koneksi.

Untuk pemenuhan online dari toko, pantau waktu sinkronisasi terakhir. Jika data toko terlalu lama tidak diperbarui, hentikan alokasi online baru dari toko tersebut dan arahkan ke gudang/toko lain. Batas stale dan ukuran buffer ditentukan lewat pilot berdasarkan frekuensi putus koneksi serta laju penjualan. Mengurangi ATP menurunkan risiko konflik tetapi bisa menahan stok yang sebenarnya masih bisa dijual. Jika kuota offline habis, kasir perlu sinkronisasi atau pengecualian supervisor yang tercatat; penjualan di luar kuota mengembalikan risiko konflik.

Kuota eksklusif dapat mencegah pemakaian ganda atas stok yang benar-benar dipisahkan. Safety buffer saja hanya mengurangi probabilitas konflik. Prototype sekarang belum memiliki kuota perangkat atau penghentian routing berbasis heartbeat.

### Alur kasir offline dan sinkronisasi

1. Sebelum menyatakan transaksi selesai, simpan detail SKU, kuantitas, serial, harga, waktu perangkat, metode pembayaran, clientTxnId yang stabil, dan status antrean dalam transaksi database lokal yang tahan restart. Penjualan dan antrean sync tidak boleh disimpan sebagai dua langkah yang dapat terpisah saat aplikasi crash.
2. Untuk pilot offline, prioritaskan pembayaran tunai. Pembayaran elektronik mengikuti kemampuan penyedia pembayaran; aplikasi tidak boleh mengklaim otorisasi pembayaran online tersedia saat jaringan mati.
3. Ketika koneksi kembali, kirim antrean secara bertahap. Retry memakai deviceId dan clientTxnId yang sama, tidak membuat ID transaksi baru. Backoff membatasi beban pengiriman ulang; waktu transaksi perangkat dan waktu penerimaan server disimpan terpisah karena jam perangkat bisa keliru.
4. Server memproses setiap transaksi secara atomik dan mengembalikan hasil per transaksi. Kunci unik memastikan efek stok/transaksi tidak diulang, termasuk ketika server sudah commit tetapi respons hilang. Ini adalah pengiriman yang dapat berulang dengan efek bisnis idempoten, bukan janji jaringan mengirim tepat sekali.
5. Klien menandai tersinkron hanya setelah hasil ACCEPTED atau DUPLICATE yang cocok diterima. Penolakan data perlu koreksi/investigasi, bukan retry buta. Kegagalan sementara dapat dicoba lagi dengan ID yang sama. Transaksi yang ditolak tetap disimpan lokal agar tidak hilang.
6. Setelah selesai, klien memperbarui snapshot stok dan menampilkan transaksi yang masih menunggu atau perlu bantuan.

Idempoten berarti sync tidak membuat pencatatan ganda. Pencegahan double-charge pada penyedia pembayaran tetap memerlukan idempotensi dan rekonsiliasi pembayaran tersendiri; endpoint sync tidak boleh digunakan untuk melakukan capture pembayaran lagi.

### Penyelesaian konflik unit terakhir

**Contoh:** stok sistem toko satu unit. Order online mereservasi unit tersebut. Kasir offline sudah menyerahkan produk ke pembeli toko, lalu mengirim transaksi saat koneksi kembali.

Prototype menerima penjualan fisik yang valid secara format, mencatat efek sekali, dan mencari reservasi online di toko yang sama. Prioritas order yang dikorbankan adalah belum dibayar sebelum sudah dibayar; dalam kelompok yang sama, yang terbaru terlebih dahulu. Ini mempertahankan komitmen pembayaran dan urutan pelanggan lebih awal sejauh memungkinkan.

Jika order dibatalkan, seluruh reservasi semua item dalam order dilepas, termasuk SKU yang tidak sedang dibutuhkan POS. Kuantitas yang diperlukan untuk penjualan fisik dikeluarkan, sisa tetap tersedia. Order yang sudah dibayar mendapat refund_required. Flag tersebut adalah kewajiban tindak lanjut, bukan bukti refund sudah dikirim.

Rancangan operasional produksi mengutamakan pemenuhan ulang dari lokasi lain sebelum pembatalan final jika stok, biaya, dan janji pengiriman memungkinkan. Pemindahan alokasi harus atomik dan tidak membuat reservasi tambahan tanpa melepas reservasi lama. Pelanggan tidak dikenai biaya tambahan akibat kesalahan stok perusahaan. Jika tidak tersedia alternatif, tawarkan perubahan waktu dengan persetujuan atau refund; jangan mengganti produk sepihak.

Pencarian lokasi lain, komunikasi pelanggan, SLA refund, dan eksekusi refund belum ada di prototype. Kode sekarang langsung membatalkan reservasi kandidat; urutan pemulihan produksi di atas bukan deskripsi perilaku yang sudah diimplementasikan.

### Selisih stok dan serial bermasalah

Jika stok sistem tidak cukup bahkan setelah rekonsiliasi, catat kuantitas terpotong dan shortfall tanpa membuat inventory negatif. Prototype menyimpan POS_DISCREPANCY sebagai bukti selisih; entri EXTERNAL ke EXTERNAL adalah catatan net-zero, bukan stok masuk atau penjualan tambahan. Laporan persediaan harus membedakannya dari perpindahan fisik biasa agar selisih tidak tertutup atau dihitung dua kali.

Serial tidak dikenal, SKU tidak cocok, status tidak sesuai, atau sudah terjual dicatat sebagai masalah untuk investigasi. Dua transaksi berbeda memakai serial yang sama tidak sama dengan retry transaksi yang sama. Prototype dapat menerima kedua kuantitas fisik sambil menandai masalah serial; ini membutuhkan rekonsiliasi manusia dan tidak membuktikan keduanya penjualan sah.

Tim inventory memeriksa selisih dan kondisi fisik; tim layanan pelanggan menangani order terdampak; tim finance menyelesaikan refund. Dalam rancangan target, kasus memiliki penanggung jawab, status, bukti, dan penyelesaian audit. Penyesuaian tidak menghapus riwayat transaksi asal. Akses perangkat harus terautentikasi dan dibatasi ke tokonya sebelum produksi agar transaksi POS palsu tidak dapat membatalkan order pelanggan.

### Trade-off dan ukuran keberhasilan

Mendahulukan fakta barang yang sudah diserahkan menghindari berpura-pura barang masih tersedia, tetapi dapat merugikan pelanggan online. Pembatasan alokasi, pencarian pemenuhan lain, dan refund adalah bagian solusi yang sama. Operasi offline mempertahankan penjualan toko tetapi menambah kompleksitas sinkronisasi dan risiko kehilangan perangkat/data lokal. Jaminan tanpa overselling penuh hanya layak untuk stok yang hak jualnya tidak dibagi ke dua pihak offline.

| Metrik | Definisi dan penggunaan |
| --- | --- |
| Keandalan sync | Transaksi lokal yang sudah dikonfirmasi server / transaksi lokal yang menunggu dikirim dalam cohort yang sama; pantau umur antrean dan jumlah gagal. Memerlukan telemetri klien, belum dapat dihitung dari server saja. |
| Latensi rekonsiliasi | Waktu sejak koneksi pulih sampai transaksi dikonfirmasi; waktu sejak transaksi terjadi dilaporkan terpisah untuk membedakan gangguan jaringan. |
| Konflik stok | Transaksi POS yang menimbulkan konflik reservasi per 1.000 transaksi POS tersinkron, beserta jumlah order online terdampak. |
| Efek ganda | Jumlah transaksi unik yang menyebabkan pemotongan stok atau pencatatan pembayaran berulang; target integritas nol. Uji capture eksternal terpisah bila ada integrasi pembayaran. |
| Pemulihan pelanggan | Proporsi order konflik yang berhasil dipenuhi dari alternatif dan waktu sampai refund selesai untuk order yang dibatalkan. |
| Selisih persediaan | Total shortfall per SKU/toko dan umur kasus selisih yang belum selesai. |

### Bukti prototype dan batas validasi

Prototype memiliki endpoint batch dengan transaksi DB terpisah, idempotensi deviceId/clientTxnId, hasil tersimpan, mutasi stok berpenjaga, rekonsiliasi reservasi multi-item, flag refund, serta serialIssues. Jalur cepat di-rollback ke savepoint sebelum jalur konflik mengambil lock order; efek serial diterapkan setelah stok. Test suite memuat skenario retry paralel, konflik paid/unpaid, multi-item, shortage, dan serial berulang. Pada validasi 2 Desember 2026 setelah perbaikan semantik test-buy dan sampel unit unik, `npm test` terhadap PostgreSQL lokal menghasilkan 184 test lulus, 0 gagal, dan 0 skipped. Hasil ini membuktikan skenario otomatis yang tersedia, bukan ketahanan klien offline atau penyelesaian refund produksi.

Klien offline, outbox tahan crash, kuota kanal/perangkat, heartbeat, autentikasi perangkat per toko, pemenuhan alternatif, dan eksekusi refund belum dibangun. Payload valid yang berbeda tetapi memakai kunci transaksi sama saat ini mengembalikan hasil awal; rancangan target sebaiknya menolak perubahan payload dengan konflik eksplisit. Audit kode memastikan serial bersifat opsional. Ketika serial dikirim, server memeriksa keberadaan serial, kecocokan SKU, dan status yang dapat dijual, tetapi tidak mencocokkan lokasi unit dengan storeCode transaksi. Serial yang tercatat di lokasi lain dapat berubah menjadi SOLD sementara pengurangan kuantitas mengikuti toko pada payload. Ini adalah batas validasi prototype; kesesuaian SKU tidak membuktikan asal toko sah, dan belum ada test khusus serial lintas toko.

Validasi berikutnya: matikan aplikasi setelah transaksi lokal tersimpan, hilangkan respons sesudah commit server lalu retry, uji dua kasir offline, payload berubah pada ID sama, jam perangkat salah, penolakan sebagian batch, serial lintas toko, serta pemulihan order/refund.


---


## Trade-off & Batasan Sistem

### Prinsip lintas kasus

| Keputusan | Manfaat | Biaya atau batas |
| --- | --- | --- |
| Identitas unit dan riwayat logistik | Menelusuri asal alokasi dan mempersempit investigasi | Presisi mengikuti kelengkapan pencatatan dan kesesuaian kemasan fisik. |
| Kode reward tersembunyi | Mengurangi klaim dari scan rak tanpa integrasi seluruh POS | Biaya kemasan, friksi membuka produk, dan risiko kebocoran kode. |
| Atribusi berbukti ditambah eksperimen | Menghubungkan sebagian pembelian dan menguji dampak tambahan | Pengumpulan bukti mahal; cakupan terbatas dan sampel bisa bias. |
| Kasir offline dengan stok teralokasi | Menjaga operasi toko dan mengurangi bentrokan kanal | Sebagian stok ditahan; kuota perangkat dan pemulihan menambah kompleksitas. |
| Pemeriksaan manusia pada kasus berisiko | Mengurangi sanksi atau penolakan keliru | Ada biaya dan waktu penanganan; perlu penanggung jawab dan antrean kasus. |

Prototype delapan jam memprioritaskan tiga alur wajib: verifikasi serial/anti-fraud, alokasi stok konkuren, dan mock rekonsiliasi POS. Kelengkapan desain produk tidak berarti seluruh solusi telah dikodekan. Batas implementasi dijelaskan per kasus; fitur di luar prototype dijelaskan sebagai usulan pengembangan.

Klaim yang tidak boleh disimpulkan dari hasil: serial valid pasti barang asli; mismatch wilayah pasti distributor melanggar; kenaikan pasokan pasti akibat iklan dan pasti terjual. Demikian pula flag refund bukan refund selesai, dan loyaltyEligible bukan poin berhasil diberikan kepada pembeli sah.

### Urutan penerapan yang diusulkan

1. Validasi alur kode wajib dan tes integritas pada clone bersih, lalu audit kesesuaian dokumen dengan versi commit yang dipresentasikan.
2. Pilot traceability pada pengiriman terpilih untuk mengukur kelengkapan data dan kemampuan penelusuran. Rencanakan kontrol kode rahasia bersama produksi sebelum pilot loyalty.
3. Uji klaim loyalty dan bukti pembelian pada kelompok terbatas sebelum menghubungkan insentif kampanye yang lebih luas. Tentukan biaya, layanan sengketa, serta aturan retur.
4. Jalankan pilot marketing dengan kelompok pembanding dan data hasil yang layak. Uji klien POS offline pada gangguan terkontrol sebelum digunakan di toko, termasuk pemulihan pelanggan.

Risiko publikasi: gunakan data fiktif untuk konsumen, struk, harga perjanjian distributor, dan kredensial perangkat. Bukti pribadi atau komersial nyata tidak dimasukkan ke repository publik.


---


## Metrik Bisnis

| Kasus | Hasil utama | Guardrail | Keputusan yang didukung | Pemilik usulan |
| --- | --- | --- | --- | --- |
| Distribusi | Cakupan penelusuran dan waktu identifikasi asal | Ketepatan peringatan dan kelengkapan bukti | Perbaikan pencatatan, investigasi, evaluasi alokasi mitra | Head of Distribution |
| Loyalty | Klaim sah terselesaikan dan waktu menerima poin | Fraud, kesalahan penahanan, biaya reward, sengketa | Penyesuaian aturan risiko, kemasan, dan layanan bantuan | CRM/Product, dibantu Fraud/Ops |
| Marketing | Dampak tambahan pada hasil terukur dan margin | Cakupan data, ketidakpastian, stockout, biaya insentif | Perluas, revisi, atau hentikan kampanye | Marketing/Growth bersama analis |
| POS | Konflik stok, keandalan sync, pemulihan pelanggan | Efek ganda, shortfall, umur antrean, refund tertunda | Penyesuaian kuota, routing, serta kapasitas penanganan | Retail Ops, Inventory, Customer Service, Finance |

Definisi metrik rinci ada di setiap kasus. Laporkan mingguan selama pilot, dengan alert operasional lebih cepat untuk efek ganda, antrean gagal, atau selisih besar. Bedakan unit, transaksi, order, akun, scan, dan kasus; gunakan denominator dan cohort yang konsisten. Dashboard bukan fitur yang seluruhnya sudah tersedia pada prototype.

Target bisnis baru ditetapkan setelah baseline dan biaya pilot tersedia. Target integritas yang tidak menunggu baseline adalah tidak ada stok negatif, tidak ada efek berulang untuk transaksi idempoten yang sama, dan tidak ada pemberian poin awal ganda per unit pada implementasi loyalty target. Target tersebut perlu dibuktikan melalui tes dan pemantauan, bukan sekadar pernyataan dokumen.
