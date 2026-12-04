import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const runtime='C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies';
const {Presentation,PresentationFile}=await import(pathToFileURL(runtime+'/node/node_modules/@oai/artifact-tool/dist/artifact_tool.mjs').href);
const out=path.resolve('tmp/presentation-build');
await fs.mkdir(out+'/renders',{recursive:true});
await fs.mkdir('output/presentation-mgmi',{recursive:true});
const E=JSON.parse(await fs.readFile(out+'/evidence.json','utf8'));
const P=Presentation.create({slideSize:{width:1280,height:720}});
const C={navy:'#15296B',ink:'#162033',muted:'#5D687B',light:'#EFF3F9',line:'#DCE2ED',white:'#FFFFFF',green:'#1C715B',amber:'#94651B'};
let slide,serial=0;const log=[],notes=[],diagrams={};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function record(v){const i=P.slides.items.length;(diagrams[i]??=[]).push(v)}
function box(x,y,w,h,fill=C.light,stroke='none',radius=0,name=''){
 return slide.shapes.add({name:name||`box-${serial++}`,geometry:radius?'roundRect':'rect',position:{left:x,top:y,width:w,height:h},fill,line:{fill:stroke,width:stroke==='none'?0:1,style:'solid'},...(radius?{borderRadius:radius}:{})});
}
function text(t,x,y,w,h,size=26,color=C.ink,bold=false,opts={}){
 const s=slide.shapes.add({name:`text-${serial++}`,geometry:'textbox',position:{left:x,top:y,width:w,height:h},fill:'none',line:{fill:'none',width:0}});
 s.text=t;s.text.style={fontSize:size,typeface:opts.mono?'Consolas':'Arial',color,bold,insets:0,autoFit:'none',wrap:'square',verticalAlignment:'top',...opts};log.push({slide:P.slides.items.length,text:t,x,y,w,h,size});return s;
}
function rule(x,y,w,color=C.line){box(x,y,w,1,color)}
function arrow(x,y,w,color=C.navy){box(x,y,w-8,2,color);slide.shapes.add({geometry:'triangle',position:{left:x+w-12,top:y-5,width:12,height:12,rotation:90},fill:color,line:{fill:'none',width:0}});record(`<path d="M${x} ${y+1} H${x+w}" stroke="${color}" fill="none" marker-end="url(#arrow)"/>`)}
function down(x,y,h){box(x,y,2,h-6,C.navy);slide.shapes.add({geometry:'triangle',position:{left:x-5,top:y+h-10,width:12,height:12,rotation:180},fill:C.navy,line:{fill:'none',width:0}});record(`<path d="M${x+1} ${y} V${y+h}" stroke="${C.navy}" fill="none" marker-end="url(#arrow)"/>`)}
function node(t,x,y,w=180,h=64,focus=false,size=24){box(x,y,w,h,focus?C.navy:C.light);text(t,x+12,y+(h-size)/2-2,w-24,h-8,size,focus?C.white:C.ink,true,{alignment:'center'});record(`<g data-node="${esc(t)}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${focus?C.navy:C.light}"/><text x="${x+w/2}" y="${y+h/2+size*.35}" text-anchor="middle" fill="${focus?C.white:C.ink}" font-size="${size}" font-weight="700">${esc(t)}</text></g>`)}
function label(t,x,y,w=400){text(t,x,y,w,26,16,C.muted,true)}
function title(t,section,n){slide=P.slides.add();slide.background.fill=C.white;text(section.toUpperCase(),64,30,1030,24,15,C.navy,true);text(t,64,72,1148,114,44,C.ink,true);rule(64,192,1152);text('MGMI',64,682,150,20,14,C.muted,true);text(String(n).padStart(2,'0'),1160,680,56,24,16,C.muted,false,{alignment:'right'});return slide}
function note(n,secs,narration,sources,extra=''){
 const str=`SLIDE ${n}${secs?' | ALOKASI '+secs+' DETIK':' | Q&A'}\n\nNARASI\n${narration}\n\n${extra?'CATATAN PRESENTER\n'+extra+'\n\n':''}SUMBER\n${sources}\nRepository: https://github.com/Adkasy/MGMI-PE-CG/tree/17cddd3\nSemua contoh memakai data fiktif.`;
 slide.speakerNotes.text=str;notes.push({slide:n,secs,narration,sources,extra});
}
function bottom(decision,metric){rule(64,582,1152);label('TRADE-OFF',64,601,140);text(decision,224,597,986,34,22);label('METRIK',64,642,140);text(metric,224,638,986,32,22,C.navy,true)}
function phone(x,y,w,h,heading){box(x,y,w,h,C.white,C.line,20);box(x+16,y+16,w-32,34,C.navy,'none',6);text('MGMI',x+30,y+22,w-60,22,16,C.white,true);text(heading,x+20,y+70,w-40,64,25,C.ink,true);return {x:x+20,y:y+146,w:w-40}}
function field(t,x,y,w){box(x,y,w,44,C.light,'none',6);text(t,x+12,y+11,w-24,28,20,C.muted)}
function button(t,x,y,w){box(x,y,w,44,C.navy,'none',6);text(t,x+8,y+10,w-16,28,20,C.white,true,{alignment:'center'})}
async function image(file,x,y,w,h){const bytes=await fs.readFile(out+'/assets/'+file);slide.images.add({blob:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),contentType:'image/png',alt:'Tangkapan prototype aktual MGMI, data fiktif',fit:'contain',position:{left:x,top:y,width:w,height:h}})}
function code(t,x,y,w,h,size=22){box(x,y,w,h,'#F3F5F9');text(t,x+20,y+18,w-40,h-30,size,C.navy,false,{mono:true})}
function rows(headers,data,x,y,widths,rowh=57){
 const vals=[headers,...data];const t=slide.tables.add({rows:vals.length,columns:headers.length,left:x,top:y,width:widths.reduce((a,b)=>a+b,0),height:42+data.length*rowh,columnWidths:widths,values:vals});
 t.borders.assign({fill:'none',width:0});
 for(let r=0;r<vals.length;r++){t.rows[r].height=r===0?42:rowh;for(let c=0;c<headers.length;c++){
  const cell=t.getCell(r,c);cell.fill=r===0?C.navy:r%2===1?C.light:C.white;
  cell.text.style={fontSize:r===0?18:20,typeface:'Arial',color:r===0?C.white:C.ink,bold:r===0||c===0,insets:{left:12,right:12,top:8,bottom:6},verticalAlignment:'middle',autoFit:'none'};
 }}return t;
}

// 01 — cover
slide=P.slides.add();slide.background.fill=C.navy;
text('MGMI',64,48,700,52,32,C.white,true);
text('Product Engineer\nConsumer Goods',64,188,1120,180,72,C.white,true);
text('Product defense dan bukti implementasi',68,402,1100,56,32,'#E4EAF6');
rule(68,510,1144,'#6B7CAC');
text('01   Empat kasus operasional',68,542,650,40,26,C.white);
text('02   Tiga alur kode wajib',68,586,650,40,26,C.white);
text('Aditya',68,665,600,24,18,'#E4EAF6');
text('3 Desember 2026',900,665,312,24,18,'#E4EAF6',false,{alignment:'right'});
note(1,20,'Saya akan membahas assignment ini dalam dua bagian. Pertama, keputusan produk untuk empat masalah operasional. Kedua, tiga alur backend yang sudah berjalan, beserta bukti integritas datanya. Prototype ini menjadi fondasi untuk menguji keputusan tersebut sebelum digunakan dalam operasi nyata.','PDF assignment, bab 3–5; PRD.md bagian 1–2.','Target total 9:15, cadangan 0:45. Appendix hanya untuk Q&A.');

// 02 — distribution
title('Serial mempersempit asal kebocoran distribusi','01 / Product defense / Distribusi',2);
label('JEJAK ALOKASI',64,220);node('Unit',64,270,120);arrow(188,302,28);node('Karton',220,270,136);arrow(360,302,28);node('Pallet',392,270,136);arrow(532,302,28);node('Distributor',564,270,168,64,true);
text('Wilayah alokasi: Surabaya',64,366,650,34,26,C.navy,true);
text('Temuan di Jakarta membuka investigasi.\nRiwayat menentukan sejauh mana asal\nproduk dapat ditelusuri.',64,418,640,120,26);
label('ILUSTRASI RANCANGAN',792,219,400);
box(792,258,420,290,C.light,'none',10);text('Penelusuran unit',816,280,368,36,28,C.ink,true);
text('MG-7K3Q-ZB9D-4M2X',816,334,368,30,22,C.navy,true,{mono:true});rule(816,383,372);
text('Asal alokasi',816,401,182,26,20,C.muted);text('Surabaya',1000,401,180,26,22,C.ink,true);
text('Wilayah temuan',816,441,182,26,20,C.muted);text('Jakarta',1000,441,180,26,22,C.ink,true);
text('Perlu investigasi',816,494,360,32,24,C.amber,true);
bottom('Presisi mengikuti kelengkapan riwayat perpindahan.','Cakupan pelacakan; waktu identifikasi asal');
note(2,65,'Kasus pertama adalah produk yang dialokasikan ke satu wilayah, lalu muncul di wilayah lain dengan harga lebih rendah. Saya memberi identitas pada setiap unit dan menghubungkannya dengan karton, pallet, serta distributor asal. Dengan begitu, temuan serial bisa ditelusuri ke pengiriman yang tercatat. Namun, lokasi berbeda belum membuktikan distributor melanggar. Konsumen dapat membawa produk ke kota lain atau terjadi penjualan ulang di tahap berikutnya. Karena itu, mismatch membuka investigasi dan tidak memicu sanksi otomatis. Trade-off utamanya adalah disiplin pencatatan: penelusuran hanya sedalam bukti yang tersedia. Saya ukur cakupan pelacakan dan waktu identifikasi asal. Selanjutnya, identitas unit yang sama juga menjadi dasar pembahasan loyalty.','PRODUCT_DEFENSE.md Kasus 1; src/modules/serial/service.js traceSerial/testBuy; src/modules/serial/repo.js traceUnit.','UI adalah ilustrasi target. Prototype memiliki agregasi tetap, trace distributor, dan test-buy REGION_MISMATCH; belum memiliki penerusan outlet, reaggregation, atau case management.');

// 03 — loyalty
title('Klaim reward memerlukan bukti akses ke produk','01 / Product defense / Loyalty',3);
text('QR luar kemasan dapat difoto\nsebelum pembelian.',64,236,570,84,30,C.ink,true);
text('Rancangan target memisahkan\npengecekan produk dari klaim reward.',64,352,570,80,28);
text('Kode rahasia di balik segel\ndan klaim satu kali per unit.',64,466,570,76,26,C.navy,true);
label('ILUSTRASI RANCANGAN',700,215,500);
let f=phone(700,254,238,300,'Cek produk');field('QR / serial publik',f.x,f.y,f.w);button('Cek produk',f.x,f.y+66,f.w);text('Tanpa klaim poin',f.x,f.y+120,f.w,34,18,C.muted);
f=phone(964,254,248,300,'Klaim reward');field('Kode di balik segel',f.x,f.y,f.w);button('Ajukan klaim',f.x,f.y+66,f.w);text('Setelah membeli',f.x,f.y+120,f.w,34,18,C.muted);
bottom('Kode tersembunyi menambah biaya kemasan dan friksi klaim.','Penyelesaian klaim sah; fraud terkonfirmasi');
note(3,65,'Pada loyalty, risiko utamanya adalah kasir atau pihak lain memfoto QR sebelum produk dibeli. Status SOLD saja belum cukup: orang yang menyimpan foto dapat mendahului pembeli setelah checkout. Rancangan saya memakai QR publik untuk pengecekan, lalu kode rahasia di balik segel untuk klaim reward melalui akun konsumen. Klaim dan ledger poin harus atomik, dengan satu klaim berhasil per unit. Di retailer tanpa integrasi POS, kode tersembunyi dan pemeriksaan risiko menjadi dasar penilaian, dengan bukti pembelian tambahan jika diperlukan. Konsekuensinya adalah biaya kemasan, friksi, dan jalur bantuan saat sengketa. Layar ini adalah rancangan target. Prototype baru menunjukkan verifikasi status satu kali dan belum menjalankan sistem poin.','PRODUCT_DEFENSE.md Kasus 2; ARCHITECTURE.md bagian 6; src/modules/serial/service.js verifySerial/claimUnit.','Prototype verify masih menggabungkan pengecekan dan klaim status CONSUMER_VERIFIED. deviceId opsional, bukan identitas pembeli. Kode rahasia, akun, ledger poin, dan claim endpoint terpisah belum tersedia.');

// 04 — marketing
title('Atribusi pembelian perlu dipisahkan dari dampak iklan','01 / Product defense / Marketing',4);
label('PEMBELIAN YANG DAPAT DIHUBUNGKAN',64,220,760);
node('Iklan',64,266,164);arrow(232,298,28);node('Lead tersimpan',264,266,260);arrow(528,298,28);node('Bukti pembelian',560,266,288,64,true);
text('Struk + kode produk + waktu pembelian',64,358,740,36,24);
label('DAMPAK TAMBAHAN KAMPANYE',64,424,780);
rows(['Wilayah','Perlakuan','Hasil terukur'],[['Uji','Tambahan iklan','Sell-out / klaim valid'],['Kontrol','Tanpa tambahan','Sumber hasil setara']],64,451,[180,270,360],40);
label('ILUSTRASI RANCANGAN',908,220,300);box(908,262,304,292,C.light,'none',10);
text('Penawaran brand',932,284,260,35,26,C.ink,true);text('Setelah pembelian',932,333,260,32,20,C.muted);
field('Unggah struk',932,390,256);button('Kirim bukti',932,458,256);
bottom('Bukti pembelian menambah friksi dan bias partisipasi.','Dampak pada hasil terukur; margin jika data memadai');
note(4,65,'Kasus marketing memiliki dua pertanyaan yang berbeda. Pertama, pembelian mana yang bisa dihubungkan dengan kampanye. Kedua, apakah kampanye menambah penjualan. Untuk pertanyaan pertama, iklan mengarah ke penawaran brand yang disimpan sebelum pembelian. Setelah membeli di Indomaret, konsumen mengirim struk dan kode produk untuk validasi. Kita tidak mengasumsikan integrasi dengan kasir retailer. Untuk dampak tambahan, saya membandingkan wilayah dengan tambahan iklan dan wilayah kontrol, sambil menjaga stok, promo, dan mekanisme klaim sebanding. Jika hanya data klaim tersedia, hasilnya disebut perubahan klaim tervalidasi, bukan seluruh penjualan retailer. Trade-off-nya adalah biaya pemeriksaan dan bias partisipasi. Seluruh alur marketing ini masih berupa rancangan produk.','PRODUCT_DEFENSE.md Kasus 3; PDF assignment bab 3 kasus 3; https://research.google/pubs/measuring-ad-effectiveness-using-geo-experiments/','Tidak ada angka lift, ROI, atau hasil pilot yang diklaim. Reward adalah penawaran brand pascapembelian, bukan diskon kasir. Metode eksperimen merujuk Google Research; desain program adalah usulan project.');

// 05 — offline product
title('Konflik unit terakhir membutuhkan pemulihan pelanggan','01 / Product defense / POS offline',5);
label('SATU UNIT, DUA KOMITMEN',64,220,700);
node('Order online',64,274,244);arrow(312,306,40);node('Unit direservasi',356,274,292,64,true);
node('Kasir offline',64,390,244);arrow(312,422,40);node('Barang diserahkan',356,390,292);
text('Saat sync: catat penjualan fisik,\nrekonsiliasi reservasi yang terdampak.',64,492,650,70,25);
label('ILUSTRASI RANCANGAN',792,220,420);box(792,262,420,294,C.light,'none',10);
text('Transaksi toko',816,284,370,36,28,C.ink,true);text('1 unit sudah diserahkan',816,340,370,32,23);
rule(816,394,372);text('Menunggu sinkronisasi',816,418,370,34,25,C.amber,true);text('Tersimpan lokal sebelum selesai',816,476,370,56,21,C.muted);
bottom('Alokasi stok eksklusif mengurangi stok yang ditawarkan online.','Konflik stok; umur antrean sync; waktu pemulihan');
note(5,65,'Ketika toko offline, kasir bisa menyerahkan unit terakhir sementara server menerima reservasi online untuk unit yang sama. Jika keduanya bebas menjual stok yang sama tanpa komunikasi, stok global realtime tidak dapat dijamin. Pencegahannya adalah hak jual yang dipisahkan, misalnya kuota offline, dan penghentian routing online saat data toko terlalu lama tidak diperbarui. Ketika konflik tetap terjadi, penjualan fisik dicatat sebagai fakta. Rancangan operasional mengutamakan pemenuhan alternatif sebelum pembatalan dan refund. Prototype sekarang langsung merekonsiliasi reservasi: order belum dibayar diprioritaskan untuk dibatalkan, lalu yang sudah dibayar ditandai perlu refund. Klien offline dan eksekusi pemulihan pelanggan belum dibangun. Berikutnya saya tunjukkan fondasi kode yang mendukung rekonsiliasi tersebut.','PRODUCT_DEFENSE.md Kasus 4; ARCHITECTURE.md bagian 7 dan 10; src/modules/pos-sync/service.js.','Outbox, kuota, heartbeat, routing alternatif, dan refund aktual merupakan rancangan target. UI antrean adalah ilustrasi rancangan.');

// 06 architecture
title('PostgreSQL menjadi penjaga integritas transaksi','02 / Code project / Arsitektur',6);
label('IMPLEMENTASI AKTUAL',64,220);
node('HTTP API',64,286,180,88);arrow(248,330,44);node('Routes',296,286,180,88);arrow(480,330,44);node('Service',528,286,180,88,true);arrow(712,330,44);node('Repository',760,286,196,88);arrow(960,330,44);node('PostgreSQL',1008,286,204,88,true);
label('VALIDASI',296,400,180);text('Express + zod',296,438,210,40,24);
label('TRANSAKSI',528,400,208);text('BEGIN / COMMIT\nROLLBACK + retry',528,438,218,80,23);
label('SQL',760,400,196);text('Parameterized\nGuarded writes',760,438,224,80,23);
label('CONSTRAINT',1008,400,210);text('CHECK + UNIQUE\nLedger stok',1008,438,220,80,23);
rule(64,574,1152);text('Modular monolith: Node.js, JavaScript ESM, Express 4, PostgreSQL 16',64,605,1152,42,26,C.navy,true);
note(6,40,'Bagian kedua berfokus pada tiga alur runnable. Saya memakai modular monolith agar transaksi bisnis tetap mudah ditelusuri. Routes menangani HTTP dan validasi, service memiliki transaksi, dan repository menyimpan SQL parameterized. PostgreSQL menjaga constraint dan konkurensi. Semua langkah terkait, termasuk ledger stok, commit atau rollback bersama. Kode memakai guarded update dan unique constraint, dengan retry seluruh transaksi untuk error tertentu. Ini menggunakan READ COMMITTED, sehingga jaminannya berasal dari statement, lock, dan constraint yang eksplisit.','ARCHITECTURE.md bagian 1–5; src/app.js; src/db/tx.js; db/migrations/001_init.sql; src/modules/*/routes.js,service.js,repo.js.','withTransaction: tiga retry setelah upaya pertama, maksimal empat upaya. Tidak ada auth penuh atau payment gateway nyata. Diagram menghilangkan modul command karena di luar fokus deck.');

// 07 serial
title('Verifikasi pertama mengubah status satu kali','02 / Code project / Verifikasi serial',7);
label('LIFECYCLE UNIT',64,220,650);
['PRODUCED','IN_WAREHOUSE','DISTRIBUTED','SOLD','CONSUMER_VERIFIED'].forEach((v,i)=>{node(v,120,258+i*62,456,42,i===4,23);if(i<4)down(348,302+i*62,18)});
text('Ownstore: IN_WAREHOUSE langsung ke SOLD',64,555,600,28,21,C.muted);
text('CAS SOLD ke CONSUMER_VERIFIED',64,588,600,28,22,C.navy,true);
label('PROTOTYPE SAAT INI',704,220,500);await image('verify.png',704,270,508,256);
text('Scan ulang: ALREADY_VERIFIED',704,584,508,32,24,C.navy,true);
text('loyaltyEligible adalah flag demo; belum menerbitkan poin.',64,631,1148,30,22,C.muted);
note(7,55,'Alur pertama adalah verifikasi serial. Unit memiliki lifecycle dari produksi sampai verifikasi konsumen, dengan riwayat status dan perubahan compare-and-set. Pada unit SOLD tanpa anomali, satu request pertama menghasilkan AUTHENTIC dan mengubah status menjadi CONSUMER_VERIFIED. Scan berikutnya menghasilkan ALREADY_VERIFIED. Unit yang belum terjual belum dapat diklaim. Evaluasi anomali juga diserialkan dengan lock unit agar request paralel melihat riwayat yang konsisten. Tes mencakup sepuluh verifikasi paralel dengan tepat satu pemenang, impossible travel, dan penyebaran perangkat. Tangkapan ini berasal dari prototype aktual. Namun AUTHENTIC merupakan hasil aturan prototype, bukan jaminan keaslian fisik, dan loyaltyEligible belum membuktikan pembeli sah atau pemberian poin.','src/modules/serial/service.js verifySerial/claimUnit/anomalyReasons; src/modules/serial/repo.js transitionUnit/scanContext; tests/serial.test.js; tangkapan aktual tmp/presentation-build/evidence.json.','Pengecualian lifecycle own channel: IN_WAREHOUSE ke SOLD dengan actor pos:. Detail ada di appendix.');

// 08 concurrency
title('Satu stok hanya menghasilkan satu reservasi berhasil','02 / Code project / Konkurensi stok',8);
label('10 REQUEST HTTP PARALEL, STOK AWAL 1',64,220,700);
for(let i=0;i<10;i++){box(64+i*53,272,43,56,i===0?C.navy:'#E1E6EF');text(String(i+1),64+i*53,287,43,30,20,i===0?C.white:C.muted,true,{alignment:'center'})}
text('1',64,355,150,110,90,C.navy,true);text('berhasil',64,458,240,42,26,C.navy,true);
text('9',318,355,150,110,90,C.muted,true);text('OUT_OF_STOCK',318,458,320,42,26,C.muted,true);
text('Akhir: available 0, reserved 1',64,528,600,38,27,C.navy,true);
label('PROTOTYPE SAAT INI',704,220,500);await image('race.png',704,270,508,260);
code('UPDATE inventory SET available = available - $3, reserved = reserved + $3\nWHERE sku = $1 AND location_code = $2 AND available >= $3;',64,593,1148,76,21);
note(8,75,'Alur kedua menguji perebutan stok secara nyata. Dalam skenario ini, stok awal satu dan sepuluh request HTTP dimulai secara paralel. Hasilnya satu order berhasil dan sembilan menerima OUT_OF_STOCK. Available menjadi nol dan reserved menjadi satu. Mekanisme utamanya ada pada SQL di bawah: syarat stok dan pengurangan terjadi pada statement yang sama. Ketika request lain menunggu row lock, PostgreSQL memeriksa kembali syarat terhadap nilai terbaru. Service mengecek rowCount dan mencatat movement hanya setelah update berhasil. Constraint nonnegatif menjadi pertahanan tambahan. Tes juga memeriksa reserved terhadap order aktif dan saldo terhadap ledger. Idempotensi order menggunakan unique key database. Karena itu, pengiriman ulang request yang sama dan sepuluh order berbeda memiliki aturan yang berbeda. Bukti ini berasal dari tes dan demo paralel, bukan collection Postman yang berurutan.','src/modules/inventory/repo.js stockStatements/moveStock; src/modules/inventory/service.js; tests/inventory.concurrency.test.js; tests/helpers.js assertInventoryConsistent; web/simulations.js runRace; tangkapan aktual evidence.json.','Jelaskan guard available >= qty dan rowCount. Jangan mengklaim semua overselling offline hilang: jaminan reservasi ini untuk state server yang sama.');

// 09 sync
title('Pengiriman ulang POS tidak mengulang efek stok','02 / Code project / POS sync',9);
label('KUNCI TRANSAKSI TETAP',64,220,640);text('(deviceId, clientTxnId)',64,261,620,48,34,C.navy,true,{mono:true});
rows(['Pengiriman','Hasil'],[['Pertama','ACCEPTED'],['Ulang','DUPLICATE']],64,341,[230,390],66);
text('Hasil tersimpan, efek stok satu kali.',64,552,620,42,27,C.navy,true);
label('PROTOTYPE SAAT INI',740,220,470);await image('pos.png',740,270,472,284);
rule(64,608,1152);text('Konflik reservasi: pending sebelum paid. Order paid mendapat refundRequired.',64,632,1152,32,22,C.muted);
note(9,65,'Alur ketiga adalah endpoint sync POS. Setiap transaksi memakai deviceId dan clientTxnId yang stabil. Insert pertama memperoleh hak proses melalui unique constraint. Request berulang membaca hasil yang tersimpan tanpa mengulang efek stok atau status serial. Dalam demo, pengiriman pertama ACCEPTED, kedua DUPLICATE, dan stok turun sekali. Setiap transaksi dalam batch memiliki transaksi database sendiri, sehingga penolakan satu transaksi tidak membatalkan tetangganya. Saat stok berkonflik, prototype membatalkan order pending sebelum paid, lalu yang terbaru lebih dulu. Seluruh item reservasi order yang dibatalkan dilepas agar invariant tetap terjaga. Order paid mendapat flag refund, belum transfer uang. Jika tetap ada shortfall, sistem mencatat discrepancy tanpa membuat stok negatif. Ini adalah rekonsiliasi server, sementara aplikasi kasir offline masih rancangan.','src/modules/pos-sync/service.js applyPhysicalSale/reconcileStock; src/modules/pos-sync/repo.js claimTransaction/saveResult; tests/pos-sync.test.js; tangkapan aktual evidence.json.','UNIQUE menjamin efek committed idempoten, bukan pengiriman jaringan exactly once. Payload valid berbeda pada key sama saat ini replay hasil awal.');

// 10 conclusion
title('Tiga alur inti memiliki bukti integritas yang teruji','02 / Code project / Bukti dan batas',10);
text('200',64,224,450,148,128,C.navy,true);text('tes lulus',64,380,400,50,34,C.navy,true);text('0 gagal   0 skipped   11 file tes',64,448,560,35,25);
text('PostgreSQL lokal · 3 Desember 2026',64,511,560,32,22,C.muted);
rows(['Alur','Bukti utama'],[['Serial','Klaim paralel satu pemenang'],['Stok','Reservasi tidak melebihi stok'],['POS','Retry tidak mengulang efek']],660,242,[150,402],65);
text('Batas produksi',660,516,552,30,23,C.ink,true);text('Loyalty penuh, marketing, klien offline,\ndan eksekusi refund belum dibangun.',660,555,552,64,23,C.muted);
const repo=text('github.com/Adkasy/MGMI-PE-CG',64,630,1120,35,24,C.navy,true);repo.hyperlink={uri:'https://github.com/Adkasy/MGMI-PE-CG',isExternal:true};
note(10,40,'Kesimpulannya, product defense mencakup empat masalah bisnis, sementara kode membuktikan tiga alur inti yang diminta assignment. Pada commit yang diperiksa, dua ratus tes lulus di PostgreSQL lokal, termasuk request HTTP paralel dan pemeriksaan konsistensi inventory. Hasil ini membuktikan skenario yang diuji, belum kesiapan produksi menyeluruh. Prioritas berikutnya adalah memvalidasi bukti kepemilikan, data marketing, ketahanan klien offline, serta pemulihan pelanggan. Detail schema, SQL, dan demo sudah saya siapkan untuk tanya jawab.','npm test 3 Desember 2026, commit 17cddd3; tmp/pdfs/assignment-review/test-results.log; tests/inventory.concurrency.test.js; tests/serial.test.js; tests/pos-sync.test.js; PRODUCT_DEFENSE.md batas per kasus.','Akhiri presentasi utama di sini. Total alokasi 9:15. Empat slide berikut hanya appendix.');

// 11 appendix model
title('Model data memisahkan kuantitas stok dan bukti serial','Appendix A / Model data',11);
label('IDENTITAS PRODUK',64,220,700);
node('Batch',64,264,200);arrow(268,296,32);node('Pallet',304,264,200);arrow(508,296,32);node('Karton',544,264,200);arrow(748,296,32);node('Unit',784,264,200,64,true);arrow(988,296,32);node('Status history',1024,264,188,64,false,22);
text('Relasi batch langsung juga ada pada unit dan karton.',64,354,1136,32,22,C.muted);
label('AKUNTANSI KUANTITAS',64,421,700);
node('Order + items',64,468,264);arrow(332,500,48);node('Inventory',384,468,264,64,true);arrow(652,500,48);node('Movements',704,468,264);text('per SKU / lokasi',388,553,400,28,22,C.muted);
text('D2C fulfillment belum mengalokasikan serial per unit.',64,626,1152,36,25,C.navy,true);
note(11,0,'Model ini memisahkan identitas unit dari akuntansi kuantitas. Hubungan kemasan menyediakan trace, sementara inventory dan movement mengelola saldo per SKU dan lokasi. Order memiliki items serta payments. POS menyimpan payload dan snapshot hasil sendiri. D2C fulfillment bekerja pada kuantitas, belum mengikat serial tertentu. Lifecycle lengkap: PRODUCED, IN_WAREHOUSE, DISTRIBUTED, SOLD, CONSUMER_VERIFIED. Jalur own channel dapat langsung IN_WAREHOUSE ke SOLD dengan actor pos:.','db/migrations/001_init.sql; ARCHITECTURE.md bagian 3, 6, 8; src/modules/serial/stateMachine.js.','Diagram adalah subset konseptual schema, bukan ERD lengkap. Rantai kemasan dilihat dari batch ke unit; trace berlawanan arah.');

// 12 appendix SQL
title('Guard dan constraint mengatur pemenang di database','Appendix B / SQL dan transaksi',12);
label('RESERVASI STOK',64,220,560);code('UPDATE inventory\nSET available = available - $3,\n    reserved = reserved + $3\nWHERE sku = $1\n  AND location_code = $2\n  AND available >= $3;',64,258,548,220,23);
label('IDEMPOTENSI POS',664,220,548);code('INSERT INTO pos_transactions (...)\nVALUES (...)\nON CONFLICT (device_id, client_txn_id)\nDO NOTHING RETURNING id;',664,258,548,220,21);
text('Lock: orders, lalu inventory terurut, lalu units',64,522,1148,38,27,C.navy,true);
text('CAS status + history + ledger berada dalam transaksi yang sama.',64,583,1148,34,24);
text('Retry seluruh transaksi untuk 40001 / 40P01; maksimal 4 upaya.',64,632,1148,30,22,C.muted);
note(12,0,'SQL pertama disalin dari guard reservasi aktual. SQL kedua dipersingkat pada daftar kolom dan values, tetapi conflict target serta perilakunya sama dengan kode. Pemeriksaan rowCount menentukan keberhasilan. Inventory dikunci terurut berdasarkan SKU dan lokasi. POS rollback savepoint sebelum jalur konflik mengambil lock order, sehingga tidak membalik urutan lock. Guard, constraint, dan transaksi bekerja bersama; retry bukan pengganti desain lock.','src/modules/inventory/repo.js; src/modules/pos-sync/repo.js; src/modules/pos-sync/service.js; src/db/tx.js; ARCHITECTURE.md bagian 4–7.','Maksimal tiga retry setelah upaya pertama. Tidak ada klaim SERIALIZABLE: isolation default READ COMMITTED.');

// 13 appendix metrics
title('Metrik pilot harus mengikuti kualitas bukti yang tersedia','Appendix C / Trade-off dan metrik',13);
rows(['Kasus','Keputusan dan trade-off','Metrik utama'],[
 ['Distribusi','Agregasi cepat; perlu disiplin riwayat','Temuan terlacak / temuan berserial valid'],
 ['Loyalty','Kode tersembunyi; biaya dan friksi','Klaim sah selesai / klaim dinilai sah'],
 ['Marketing','Bukti + kontrol; bias partisipasi','Dampak hasil terukur + ketidakpastian'],
 ['POS','Kuota offline; ATP online berkurang','Konflik per 1.000 transaksi POS sync']
],64,242,[172,486,494],75);
text('Target bisnis ditetapkan setelah baseline pilot tersedia.',64,627,1148,36,27,C.navy,true);
note(13,0,'Distribusi juga mengukur median dan p95 waktu identifikasi asal serta kelengkapan perpindahan. Loyalty memisahkan klaim pending dan sengketa. Marketing menamai hasil sesuai sumber: sell-out jika data sell-out layak, atau klaim tervalidasi jika hanya itu yang tersedia. Margin inkremental dihitung hanya jika input dapat dipercaya. POS memantau umur antrean, shortfall, order terdampak, dan waktu refund selesai. Target integritas nol efek ganda berbeda dari target bisnis berbasis baseline.','PRODUCT_DEFENSE.md bagian Metrik Bisnis dan tabel metrik setiap kasus.','Semua merupakan metrik yang diusulkan, belum dashboard produksi atau hasil pilot. Denominator memakai cohort yang konsisten.');

// 14 appendix demo
title('Demo membedakan lifecycle, replay, dan konkurensi nyata','Appendix D / Panduan demo dan referensi',14);
rows(['Alur','Urutan demonstrasi','Hasil yang diperiksa'],[
 ['Serial','SOLD, verify, lalu verify ulang','AUTHENTIC; ALREADY_VERIFIED'],
 ['Stok','Fixture 1/0/0; 10 order paralel','1 sukses; 9 OUT_OF_STOCK'],
 ['POS','Kirim payload sama dua kali','ACCEPTED; DUPLICATE; stok −1']
],64,242,[150,504,498],68);
text('UI browser',64,528,250,32,23,C.navy,true);text('localhost:3000',340,528,850,32,23);
text('Postman',64,575,250,32,23,C.navy,true);text('docs/postman/ — lifecycle dan replay berurutan',340,575,850,32,23);
text('Tes paralel',64,622,250,32,23,C.navy,true);text('npm test — PostgreSQL _test, guard aktif',340,622,850,32,23);
note(14,0,'Gunakan database demo lokal terpisah dari _test untuk demonstrasi manual. Ikuti README untuk setup. Fixture browser SKU-DEMO-001 ada di DEMO_RACE dan DEMO_POS. Race harus dimulai available satu, reserved nol, quarantine nol. Setelah race, gunakan tombol cancel agar dapat diulang; seed tidak mereset saldo terpakai. Untuk serial, jual satu unit DEMO_POS lalu verify dua kali. Untuk POS, gunakan payload serta clientTxnId yang sama; jangan membuat ID baru saat retry. Capture cadangan tersedia pada slide 7, 8, 9. Untuk bukti konkurensi gunakan npm test, sebab Postman collection berurutan.','README.md; docs/API.md; docs/postman/README.md; web/simulations.js; tests/databaseGuard.js; tests/web.test.js.','Jangan reset atau truncate database demo saat presentasi. Semua capture deck dibuat di database _test yang diverifikasi sebelum fixture ditulis. Tidak ada kredensial dalam deck.');

await fs.writeFile(out+'/speaker-notes.json',JSON.stringify(notes,null,2));
await fs.writeFile(out+'/text-layout.json',JSON.stringify(log,null,2));
await fs.writeFile(out+'/deck.proto.json',JSON.stringify(P.toProto()));
await fs.mkdir('docs/diagrams/presentation',{recursive:true});
for(const n of [2,4,5,6,7,11]){
 const slug='mgmi-slide-'+String(n).padStart(2,'0');const head=log.find(v=>v.slide===n&&v.size===44)?.text??'MGMI';
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" role="img" aria-labelledby="${slug}-title ${slug}-desc"><title id="${slug}-title">${esc(head.slice(0,60))}</title><desc id="${slug}-desc">Diagram presentasi MGMI berdasarkan kode dan product defense; detail dan batas tersedia pada speaker notes.</desc><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10Z" fill="${C.navy}"/></marker></defs>${(diagrams[n]??[]).filter(s=>s.startsWith('<path')).join('')}${(diagrams[n]??[]).filter(s=>!s.startsWith('<path')).join('')}</svg>`;
 await fs.writeFile('docs/diagrams/presentation/'+slug+'.html',`<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(head)}</title><style>body{margin:0;background:white;color:${C.ink};font-family:Arial,system-ui,sans-serif}.diagram-container{width:100%;overflow-x:auto}svg{display:block;width:100%;min-width:1280px}h1{font-size:28px;margin:32px 64px}</style><body><h1>${esc(head)}</h1><div class="diagram-container">${svg}</div></body></html>`);
}
for(let i=0;i<P.slides.items.length;i++){
 const png=await P.export({slide:P.slides.items[i],format:'png',scale:1});
 await fs.writeFile(out+`/renders/slide-${String(i+1).padStart(2,'0')}.png`,new Uint8Array(await png.arrayBuffer()));
 console.log('Rendered',i+1);
}
await (await PresentationFile.exportPptx(P)).save(out+'/candidate.pptx');
console.log('Candidate exported',P.slides.items.length,'slides');
