import fs from 'node:fs/promises';
const before=JSON.parse(await fs.readFile('tmp/presentation-build/raw-before-tech.json','utf8')).structuredContent;
const exemplar=before.slides.find(s=>s.objectId==='p11');
const C={navy:'#15296B',ink:'#162033',muted:'#5D687B',light:'#EFF3F9',line:'#DCE2ED',white:'#FFFFFF'};
const rgb=h=>({red:parseInt(h.slice(1,3),16)/255,green:parseInt(h.slice(3,5),16)/255,blue:parseInt(h.slice(5,7),16)/255});
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const batches=[],metadata=[];let req,pg,n=0,svg=[];
const id=()=>pg+'_o'+(++n);
const shapeText=e=>e.shape?.text?.textElements?.map(t=>t.textRun?.content??'').join('').trim()??'';
const elem=(x,y,w,h)=>({pageObjectId:pg,size:{width:{magnitude:w,unit:'PT'},height:{magnitude:h,unit:'PT'}},transform:{scaleX:.75,scaleY:.75,translateX:x*.75,translateY:y*.75,unit:'PT'}});
function rect(x,y,w,h,fill=C.light){const objectId=id();req.push({createShape:{objectId,shapeType:'RECTANGLE',elementProperties:elem(x,y,w,h)}},{updateShapeProperties:{objectId,shapeProperties:{shapeBackgroundFill:{solidFill:{color:{rgbColor:rgb(fill)},alpha:1}},outline:{propertyState:'NOT_RENDERED'}},fields:'shapeBackgroundFill,outline'}});svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`);return objectId}
function text(t,x,y,w,h,size=24,color=C.ink,bold=false,mono=false){const objectId=id();req.push({createShape:{objectId,shapeType:'TEXT_BOX',elementProperties:elem(x,y,w,h)}},{insertText:{objectId,text:t,insertionIndex:0}},{updateShapeProperties:{objectId,shapeProperties:{shapeBackgroundFill:{propertyState:'NOT_RENDERED'},outline:{propertyState:'NOT_RENDERED'},contentAlignment:'TOP'},fields:'shapeBackgroundFill,outline,contentAlignment'}},{updateTextStyle:{objectId,textRange:{type:'ALL'},style:{fontFamily:mono?'Consolas':'Arial',fontSize:{magnitude:size*.75,unit:'PT'},bold,foregroundColor:{opaqueColor:{rgbColor:rgb(color)}}},fields:'fontFamily,fontSize,bold,foregroundColor'}},{updateParagraphStyle:{objectId,textRange:{type:'ALL'},style:{lineSpacing:100,spaceAbove:{magnitude:0,unit:'PT'},spaceBelow:{magnitude:0,unit:'PT'}},fields:'lineSpacing,spaceAbove,spaceBelow'}});String(t).split('\n').forEach((s,i)=>svg.push(`<text x="${x+8}" y="${y+size+3+i*size*1.2}" fill="${color}" font-size="${size}" font-family="${mono?'Consolas,monospace':'Arial,system-ui,sans-serif'}"${bold?' font-weight="700"':''}>${esc(s)}</text>`));return objectId}
function replace(objectId,t){req.push({deleteText:{objectId,textRange:{type:'ALL'}}},{insertText:{objectId,text:t,insertionIndex:0}})}
function start(key,title){pg='mgmi_tech_'+key;n=0;req=[];svg=[];const objectIds={[exemplar.objectId]:pg};for(const e of exemplar.pageElements)objectIds[e.objectId]=pg+'_base_'+e.objectId;
 req.push({duplicateObject:{objectId:exemplar.objectId,objectIds}});
 const keep=new Set(['p11_i39','p11_i2','p11_i3','p11_i4','p11_i5']);
 for(const e of exemplar.pageElements){if(!keep.has(e.objectId))req.push({deleteObject:{objectId:objectIds[e.objectId]}})}
 replace(objectIds.p11_i39,'02 / CODE PROJECT / DETAIL TEKNIS');replace(objectIds.p11_i2,title);replace(objectIds.p11_i5,'T');
 metadata.push({id:pg,title,footerId:objectIds.p11_i5,role:'Detail teknis opsional',exemplar:'p11',mapping:'Keep title, section, top rule, MGMI and footer; replace conceptual body with native editable technical content; no media in exemplar.'});
}
function end(notes,sources){metadata.at(-1).notes=`DETAIL TEKNIS OPSIONAL\n\nNARASI\n${notes}\n\nSUMBER\n${sources}\nRepository: https://github.com/Adkasy/MGMI-PE-CG/tree/17cddd3\n\nBatas: subset implementasi aktual, bukan sistem produksi lengkap.`;batches.push(req);metadata.at(-1).svg=svg.join('');}
function heading(t,x,y,w=700){text(t,x,y,w,28,17,C.muted,true)}
function tablebox(name,fields,x,y,w){const h=58+fields.length*32;rect(x,y,w,h);rect(x,y,w,44,C.navy);text(name,x+8,y+5,w-16,34,25,C.white,true,true);fields.forEach((f,i)=>text(f,x+8,y+47+i*32,w-16,36,21,C.ink,false,true));return {x,y,w,h}}
function connector(points,label='',lx=0,ly=0,lw=100){
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],objectId=id();const dx=b[0]-a[0],dy=b[1]-a[1];
  req.push({createLine:{objectId,lineCategory:'STRAIGHT',elementProperties:{pageObjectId:pg,size:{width:{magnitude:Math.abs(dx)||1,unit:'PT'},height:{magnitude:Math.abs(dy)||1,unit:'PT'}},transform:{scaleX:dx===0?0:Math.sign(dx)*.75,scaleY:dy===0?0:Math.sign(dy)*.75,translateX:a[0]*.75,translateY:a[1]*.75,unit:'PT'}}}},{updateLineProperties:{objectId,lineProperties:{lineFill:{solidFill:{color:{rgbColor:rgb(C.navy)},alpha:1}},weight:{magnitude:1.25,unit:'PT'},...(i===points.length-1?{endArrow:'FILL_ARROW'}:{})},fields:'lineFill,weight'+(i===points.length-1?',endArrow':'')}});
 }
 svg.push(`<path d="${points.map((p,i)=>(i?'L':'M')+p.join(' ')).join(' ')}" fill="none" stroke="${C.navy}" stroke-width="2" marker-end="url(#arr)"/>`);
 if(label){rect(lx,ly,lw,25,C.white);text(label,lx,ly,lw,26,17,C.muted,true)}
}
function code(t,x,y,w,h,size=22){rect(x,y,w,h,'#F3F5F9');text(t,x+12,y+12,w-24,h-24,size,C.navy,false,true)}
function foot(t){rect(64,615,1152,1,C.line);text(t,64,630,1152,40,22,C.muted)}
function nativeTable(headers,rows,x,y,widths,rowh=65){const objectId=id();req.push({createTable:{objectId,rows:rows.length+1,columns:headers.length,elementProperties:{pageObjectId:pg,transform:{scaleX:1,scaleY:1,translateX:x*.75,translateY:y*.75,unit:'PT'}}}});
 req.push({updateTableColumnProperties:{objectId,columnIndices:widths.map((_,i)=>i),tableColumnProperties:{columnWidth:{magnitude:32,unit:'PT'}},fields:'columnWidth'}});
 widths.forEach((w,i)=>req.push({updateTableColumnProperties:{objectId,columnIndices:[i],tableColumnProperties:{columnWidth:{magnitude:w*.75,unit:'PT'}},fields:'columnWidth'}}));
 [headers,...rows].forEach((row,r)=>{req.push({updateTableRowProperties:{objectId,rowIndices:[r],tableRowProperties:{minRowHeight:{magnitude:(r?rowh:44)*.75,unit:'PT'}},fields:'minRowHeight'}});row.forEach((t,c)=>{req.push({insertText:{objectId,cellLocation:{rowIndex:r,columnIndex:c},text:t,insertionIndex:0}},{updateTextStyle:{objectId,cellLocation:{rowIndex:r,columnIndex:c},textRange:{type:'ALL'},style:{fontFamily:'Arial',fontSize:{magnitude:(r?21:19)*.75,unit:'PT'},bold:!r||!c,foregroundColor:{opaqueColor:{rgbColor:rgb(r?C.ink:C.white)}}},fields:'fontFamily,fontSize,bold,foregroundColor'}},{updateTableCellProperties:{objectId,tableRange:{location:{rowIndex:r,columnIndex:c},rowSpan:1,columnSpan:1},tableCellProperties:{tableCellBackgroundFill:{solidFill:{color:{rgbColor:rgb(r?(r%2?C.light:C.white):C.navy)},alpha:1}},contentAlignment:'MIDDLE'},fields:'tableCellBackgroundFill,contentAlignment'}})})});
 req.push({updateTableBorderProperties:{objectId,tableRange:{location:{rowIndex:0,columnIndex:0},rowSpan:rows.length+1,columnSpan:headers.length},borderPosition:'ALL',tableBorderProperties:{tableBorderFill:{solidFill:{color:{rgbColor:rgb(C.white)},alpha:0}},weight:{magnitude:1,unit:'PT'}},fields:'tableBorderFill,weight'}});
 return objectId;
}
function step(t,body,x,y,w=240){rect(x,y,w,64,C.navy);text(t,x+8,y+12,w-16,44,25,C.white,true);text(body,x,y+82,w,104,23)}

// Physical table subset: FK arrows point to referenced column rows.
start('packaging','Foreign key menghubungkan unit ke jalur distribusinya');
heading('SUBSET SCHEMA AKTUAL — PANAH DARI FK MENUJU PK',64,212,1120);
connector([[424,375],[468,375],[468,315],[512,315]],'N : 1',428,327,74);
connector([[808,347],[860,347],[860,315],[912,315]],'N : 1',817,279,82);
connector([[1216,347],[1240,347],[1240,555],[1216,555]]);
connector([[912,379],[872,379],[872,555],[808,555]]);
connector([[512,379],[488,379],[488,555],[512,555]]);
tablebox('units',['id             uuid PK','serial         text UQ','carton_id      uuid FK','batch_id       uuid FK','status         text'],64,256,360);
tablebox('cartons',['id          uuid PK','pallet_id   uuid FK','batch_id    uuid FK'],512,256,296);
tablebox('pallets',['id             uuid PK','distributor_id uuid FK','batch_id       uuid FK'],912,256,304);
tablebox('batches',['id          uuid PK','sku         text FK'],512,496,296);
tablebox('distributors',['id          uuid PK','region      text'],912,496,304);
text('distributor_id boleh NULL sebelum pallet dikirim.',64,548,424,57,20,C.muted);
foot('Kolom dipilih untuk trace. units.batch_id juga menunjuk batches.id; ON DELETE default NO ACTION.');
end('Setiap unit menyimpan carton_id, sehingga satu karton dapat mempunyai banyak unit. Karton menyimpan pallet_id, dan pallet memiliki distributor_id yang nullable. Panah menunjukkan FK ke kolom PK yang dirujuk. Pallet yang belum dialokasikan tidak mempunyai distributor. Batch juga direferensikan oleh pallet, karton, dan unit. Pada diagram, garis units.batch_id tidak ditampilkan untuk menghindari silang, tetapi field dan catatan tetap menyebutkannya. Semua FK memakai ON DELETE default NO ACTION. Kolom SKU dan lokasi unit juga memiliki referensi ke master, tidak ditampilkan dalam subset ini. PK/UQ menjaga identitas unik, bukan membuktikan isi fisik kemasan.','db/migrations/001_init.sql tables units/cartons/pallets/batches/distributors; ARCHITECTURE.md bagian 3.');

start('trace','Satu serial ditelusuri melalui JOIN ke distributor asal');
heading('GET /serials/:serial/trace',64,212,1148);
code('SELECT u.serial, c.code, p.code, d.name, d.region\nFROM units u\nJOIN cartons c ON c.id = u.carton_id\nJOIN pallets p ON p.id = c.pallet_id\nLEFT JOIN distributors d\n  ON d.id = p.distributor_id\nWHERE u.serial = $1;',64,264,772,270,22);
heading('CONTOH DATA FIKTIF',900,252,316);
text('Unit U001\nKarton K001\nPallet P001\nDistributor Surabaya A',900,300,316,168,25,C.navy,true);
text('LEFT JOIN tetap menampilkan unit tanpa distributor.',64,548,1152,44,24);
foot('Respons aktual juga memuat batch, riwayat status lengkap, serta 20 scan terbaru.');
end('Trace dimulai dari serial yang unik. JOIN karton dan pallet menentukan jalur kemasan. LEFT JOIN distributor penting karena unit yang belum dikirim tetap dapat ditelusuri. Contoh kanan memakai identifier fiktif untuk menjelaskan hasil, bukan tangkapan API. Query disederhanakan: implementasi asli juga membangun objek batch, carton, pallet, distributor, mengambil seluruh history, dan dua puluh scan terbaru. Trace adalah endpoint admin yang mengikuti konfigurasi API key, sementara verify publik tidak mengungkap rincian distribusi internal. Riwayat setelah distributor belum tersedia bila mitra berikutnya tidak dicatat.','src/modules/serial/repo.js traceUnit; src/modules/serial/service.js traceSerial; src/modules/serial/routes.js; docs/API.md.');

start('order_model','Order, pembayaran, dan saldo stok memiliki peran terpisah');
heading('RELASI FISIK ORDER DAN PEMBAYARAN',64,212,1152);
connector([[400,315],[496,315]],'N : 1',410,276,76);
connector([[920,347],[872,347],[872,315],[824,315]],'N : 1',830,279,82);
tablebox('order_items',['order_id   uuid PK/FK','sku        text PK/FK','qty        int > 0'],64,256,336);
tablebox('orders',['id              uuid PK','location_code   text FK','status          text','idempotency_key text UQ'],496,256,328);
tablebox('payments',['id          uuid PK','order_id    uuid FK','payment_ref text UQ'],920,256,296);
// These tables are logically reconciled, not joined by a schema FK.
tablebox('inventory',['PK (sku, location_code)','available / reserved / quarantine'],64,480,528);
tablebox('inventory_movements',['sku + location_code','from_bucket / to_bucket / qty'],688,480,528);
foot('Order_items.order_id dan payments.order_id menunjuk orders.id; ledger terhubung secara logis.');
end('Order adalah komitmen pelanggan, order_items menyimpan kuantitas per SKU, payments menyimpan hasil pencatatan pembayaran. FK order_items.order_id dan payments.order_id sama-sama menunjuk orders.id; panah bergerak dari FK ke PK. Satu order dapat mempunyai banyak items dan beberapa catatan payment yang berbeda referensinya. Inventory mempunyai PK gabungan SKU dan lokasi, dengan tiga bucket nonnegatif. Inventory_movements menyimpan audit perpindahan per SKU dan lokasi. Schema tidak memiliki FK langsung dari order_items ke inventory atau dari movements ke inventory; hubungannya ditegakkan oleh write path dan invariant. Produk dan lokasi adalah master FK tambahan yang disingkat. Snapshot saldo dan ledger selalu diubah pada transaksi yang sama.','db/migrations/001_init.sql tables orders/order_items/payments/inventory/inventory_movements; src/modules/inventory/repo.js moveStock; tests/helpers.js.');

start('reservation','Reservasi multi-item berhasil atau dibatalkan bersama');
heading('SATU TRANSAKSI DATABASE',64,212,1152);
step('1  Klaim order','UNIQUE key diklaim\nsebelum efek stok.',64,264,240);
step('2  Expiry + lock','Lepas order expired.\nLock inventory terurut.',368,264,240);
step('3  Reservasi','Guard setiap SKU.\nMovement ikut transaksi.',672,264,240);
step('4  Commit','Saldo dan order\ntersimpan bersama.',976,264,240);
connector([[308,296],[360,296]]);connector([[612,296],[664,296]]);connector([[916,296],[968,296]]);
rect(64,488,544,112);text('D2C: salah satu SKU tidak cukup',80,499,512,34,25,C.navy,true);text('ROLLBACK seluruh order; HTTP 409.',80,545,512,40,23);
rect(672,488,544,112);text('Marketplace: stok tidak cukup',688,499,512,34,25,C.navy,true);text('Rollback savepoint; flag refund.',688,545,512,48,22);
foot('D2C: TTL default 15 menit. Marketplace langsung PAID; oversold menjadi OVERSOLD_REFUND_REQUIRED.');
end('createOrder berjalan pada withTransaction. Order lebih dulu mengklaim idempotency key di database. Service membaca master produk, menghitung uang dengan BigInt, menulis items, lalu mengurus lazy expiry. Seluruh inventory terkait, termasuk item lain dari order yang expired, dikunci dengan urutan konsisten. Setiap reserve menggunakan guarded SQL dan menulis ledger. Jika D2C gagal pada salah satu item, transaksi me-rollback seluruh order. Marketplace berbeda: savepoint membatalkan semua reservasi parsial dan ledger, tetapi order dipertahankan sebagai OVERSOLD_REFUND_REQUIRED. Expiry juga tersedia sebagai HTTP job, bukan timer dalam proses. Diagram menyederhanakan urutan langkah tanpa menghilangkan batas transaksi.','src/modules/inventory/service.js createOrder/expireReservations; src/modules/inventory/repo.js insertOrder/reservationSavepoint/moveStock; src/config.js; tests/inventory.concurrency.test.js.');

start('verify_logic','Lock unit menjaga evaluasi scan paralel tetap konsisten');
heading('POST /serials/verify — PRIORITAS HASIL',64,212,1152);
nativeTable(['Hasil','Kondisi utama','Efek klaim'],[
 ['UNKNOWN','Serial tidak ditemukan','Tidak ada'],
 ['SUSPICIOUS','Aturan anomali terpenuhi','Tidak ada'],
 ['NOT_YET_SOLD','Status sebelum SOLD','Tidak ada'],
 ['AUTHENTIC','SOLD, tanpa anomali','CAS ke verified'],
 ['ALREADY_VERIFIED','Sudah terverifikasi','Tidak berulang']
],64,264,[288,288,208],55);
heading('DEFAULT ATURAN ANOMALI',904,252,312);
text('Impossible travel',904,300,312,36,25,C.navy,true);text('Jarak ≥ 100 km\ndan kecepatan ≥ 900 km/jam',904,344,312,82,23);
text('Device spread',904,450,312,36,25,C.navy,true);text('≥ 3 perangkat berbeda\ndalam 24 jam',904,494,312,82,23);
foot('Unit lock dahulu, lalu evaluasi scan, CAS status, history, dan scan_event; semuanya satu transaksi.');
end('verifySerial mengambil lock FOR UPDATE pada unit jika ditemukan, lalu mengambil waktu clock_timestamp dan scanContext. Ini menjaga scan paralel tidak sama-sama melewatkan riwayat satu sama lain. Prioritas respons adalah UNKNOWN, lalu SUSPICIOUS, lalu berdasarkan status. Karena itu unit yang sebelumnya verified masih dapat menghasilkan SUSPICIOUS jika scan baru anomali. Status SOLD dapat diubah satu kali dengan CAS dan history. Setiap request valid menulis scan_event, termasuk serial tidak dikenal dengan unit_id NULL. Default impossible travel memerlukan kedua syarat jarak dan kecepatan, dengan selisih waktu minimal satu menit. Device spread menghitung perangkat berbeda, termasuk scan sekarang. Ini adalah sinyal risiko, bukan pembuktian keaslian fisik atau identitas pembeli.','src/modules/serial/service.js verifySerial/anomalyReasons/claimUnit; src/modules/serial/repo.js getUnit/scanContext/transitionUnit/insertScan; src/config.js; tests/serial.test.js.');

start('idempotency','Database membatasi efek berulang pada setiap operasi');
nativeTable(['Operasi','Penjaga database','Perilaku pengiriman ulang'],[
 ['Order','UNIQUE idempotency_key\nUNIQUE (channel, external_order_id)','Kembali ke order yang sama'],
 ['Pembayaran','UNIQUE payment_ref','Kembali ke hasil payment awal'],
 ['POS sync','UNIQUE (device_id, client_txn_id)','Kembali ke snapshot result'],
 ['Status unit','WHERE status = expectedStatus','Perubahan hanya jika CAS menang']
],64,252,[196,512,444],74);
text('Idempoten menjaga efek bisnis committed saat request dikirim ulang.',64,620,1152,40,24,C.navy,true);
end('Idempotensi tidak memakai map di memory atau check-then-insert. Unique constraint dan ON CONFLICT DO NOTHING menentukan request yang boleh mengerjakan efek bisnis. Replay order mengembalikan detail order saat ini; replay payment mempertahankan hasil pencatatan payment; replay POS mengembalikan snapshot result tersimpan. Key payment tidak boleh dipakai order berbeda. Status unit memakai CAS, sehingga permintaan transisi identik berikutnya tidak otomatis dianggap sukses. Batas penting: payload POS valid yang berubah dengan key sama masih mengembalikan hasil pertama, tanpa perbandingan hash. Ini jaminan efek committed idempoten, bukan jaringan mengirim tepat sekali. Sistem juga belum melakukan capture atau refund melalui gateway nyata.','db/migrations/001_init.sql unique constraints; src/modules/inventory/repo.js insertOrder/insertPayment; src/modules/pos-sync/repo.js claimTransaction; src/modules/serial/repo.js transitionUnit.');

start('pos_conflict','POS melepas seluruh reservasi order yang dikorbankan');
heading('JALUR KONFLIK SETELAH FAST PATH GAGAL',64,212,1152);
step('1  Rollback','Batalkan seluruh efek\ndan lock fast path.',64,264,240);
step('2  Lock terurut','Orders, inventory,\nlalu units.',368,264,240);
step('3  Rekonsiliasi','Batalkan kandidat.\nLepas semua itemnya.',672,264,240);
step('4  Simpan hasil','Jual fisik, serial,\nsnapshot; COMMIT.',976,264,240);
connector([[308,296],[360,296]]);connector([[612,296],[664,296]]);connector([[916,296],[968,296]]);
heading('PRIORITAS KANDIDAT',64,490,540);text('PENDING_PAYMENT sebelum PAID.\nDalam kelompok: order terbaru dahulu.',64,528,540,74,25,C.navy,true);
heading('JIKA SALDO TETAP KURANG',688,490,528);text('Catat deducted dan shortfall.\nPOS_DISCREPANCY menjaga saldo ≥ 0.',688,528,528,74,24);
foot('Urutan penguncian berbeda dari prioritas pembatalan. Paid mendapat refundRequired; belum ada refund aktual.');
end('Fast path mencoba pengurangan semua item di dalam savepoint. Jika ada yang gagal, rollback savepoint melepas efek dan lock sebelum mengambil order lock. Jalur konflik mengambil kandidat berdasarkan ID untuk urutan lock, lalu semua SKU terkait dikunci terurut. Kandidat baru yang muncul setelah inventory lock memicu retry seluruh transaksi dengan 40001. Setelah lock, prioritas korban adalah pending sebelum paid dan terbaru dahulu. Order multi-item yang dibatalkan melepaskan semua reservasinya, bukan hanya SKU yang diminta POS. Penjualan fisik kemudian memotong available. Jika kurang, selisih dicatat sebagai EXTERNAL ke EXTERNAL yang net zero. Serial diproses terakhir dan masalahnya menjadi serialIssues. Hasil tersimpan commit bersama efek stok.','src/modules/pos-sync/service.js tryFastSale/reconcileStock/cancelVictim/applySerials/applyPhysicalSale; src/modules/pos-sync/repo.js lockCandidates; tests/pos-sync.test.js.');

start('invariants','Tes memeriksa saldo, ledger, dan efek transaksi bersama');
nativeTable(['Invariant','Penjaga implementasi','Bukti pengujian'],[
 ['Saldo ≥ 0','CHECK + guarded UPDATE','Perebutan stok 1 dan 5'],
 ['Reserved konsisten','Transaksi seluruh item order','Reserved = total order aktif'],
 ['Ledger cocok saldo','Movement dalam transaksi sama','Saldo = masuk − keluar'],
 ['Efek tidak berulang','UNIQUE / CAS + transaksi','Order, payment, verify, POS paralel']
],64,252,[244,442,466],72);
text('200 tes lulus pada PostgreSQL nyata',64,622,1152,38,28,C.navy,true);
end('Tes mengirim request HTTP yang benar-benar overlap lewat Promise.all pada port ephemeral, dengan pool max sepuluh. Helper assertInventoryConsistent memeriksa tiga bucket nonnegatif, reserved sama dengan qty order aktif, serta saldo setiap bucket sesuai ledger. DB test memakai nama berakhiran _test dan guard menolak override nama database. File dijalankan serial agar fixture tidak saling mengganggu. Hasil terbaru 3 Desember 2026 pada commit 17cddd3: dua ratus lulus, nol gagal, nol skipped, sebelas file. Pengujian mencakup lebih banyak skenario daripada baris ringkasan ini. Ini tidak membuktikan ketahanan klien offline yang belum dibuat, keamanan produksi menyeluruh, ataupun refund gateway.','tests/setup.js; tests/databaseGuard.js; tests/helpers.js; tests/inventory.concurrency.test.js; tests/serial.test.js; tests/pos-sync.test.js; vitest.config.js; npm test 3 Desember 2026 commit 17cddd3.');

await fs.writeFile('tmp/presentation-build/technical-batches.json',JSON.stringify(batches));
await fs.writeFile('tmp/presentation-build/technical-metadata.json',JSON.stringify(metadata,null,2));
await fs.mkdir('docs/diagrams/presentation',{recursive:true});
for(const m of metadata.filter(x=>['packaging','order_model','reservation','pos_conflict'].some(k=>x.id.endsWith(k)))){
const slug=m.id.replaceAll('_','-');const svgBody=m.svg;const doc=`<!doctype html><html lang="id"><meta charset="utf-8"><title>${esc(m.title)}</title><style>body{margin:0;background:white;font-family:Arial,system-ui,sans-serif;color:${C.ink}}h1{margin:32px 64px;font-size:28px}.diagram-container{width:100%;overflow-x:auto}svg{display:block;width:100%;min-width:1280px}</style><body><h1>${esc(m.title)}</h1><div class="diagram-container"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" role="img" aria-labelledby="${slug}-title ${slug}-desc"><title id="${slug}-title">${esc(m.title.slice(0,60))}</title><desc id="${slug}-desc">Subset implementasi MGMI berdasarkan foreign key dan service aktual, dengan batas yang dijelaskan di speaker notes.</desc><defs><marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8Z" fill="${C.navy}"/></marker></defs>${svgBody}</svg></div></body></html>`;await fs.writeFile('docs/diagrams/presentation/'+slug+'.html',doc);
}
console.log(JSON.stringify({slides:metadata.map(m=>({id:m.id,title:m.title})),requests:batches.map(b=>b.length)}));
