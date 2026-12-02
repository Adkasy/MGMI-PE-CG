# PRD: MGMI Traceability, Omnichannel Stock & Offline POS (Prototype)

> Dokumen ini adalah sumber kebenaran untuk Codex. Baca `AGENTS.md` dulu untuk aturan main.
> Narasi memakai Bahasa Indonesia, identifier/kode memakai bahasa Inggris.

## 1. Konteks & tujuan

MGMI memproduksi dan mendistribusikan produk functional nutrition bernilai tinggi lewat banyak jalur: D2C online, marketplace, distributor, jaringan retail modern (Indomaret), dan toko fisik sendiri (POS Ownstore). Masalah operasional: kebocoran wilayah distribusi (gray-market), fraud poin loyalty dari scan kemasan, atribusi marketing ke penjualan fisik, dan kasir POS yang harus tetap jalan saat internet padam.

**Tujuan prototype:** membangun fondasi backend yang mengawal aliran produk dan data dari lini produksi pabrik sampai ke tangan konsumen, dengan fokus pada **integritas data dan konkurensi**. Ini adalah bukti konsep, bukan produk jadi.

**Penilaian (jadi prioritas kita):** Product Thinking 50%, Data Integrity & Concurrency 25%, Serialisasi & Anti-Counterfeit 15%, Offline POS & Sync 10%.

### Deliverables yang diminta (repo GitHub publik)

1. Runnable code untuk 3 alur inti: **(a)** verifikasi serial hologram + anti-fraud, **(b)** alokasi stok pesanan dengan proteksi konkurensi, **(c)** mock endpoint rekonsiliasi transaksi offline POS.
2. `ARCHITECTURE.md` (diagram, skema DB, alasan teknologi).
3. `PRODUCT_DEFENSE.md` (jawaban 4 kasus operasional + trade-off + metrik). **Ditulis owner, bukan Codex.**
4. Automated test minimal: race condition stok, siklus status hologram, idempotensi sync offline.

## 2. Scope

### In scope (dikodekan)

- Serialisasi batch (unit -> karton -> pallet), state machine status unit, verifikasi keaslian, deteksi anomali scan, trace unit ke distributor, test-buy.
- Stok per lokasi (3 bucket: available / reserved / quarantine), reserve atomik, siklus hidup order, expiry reservasi, idempotensi order & payment.
- Endpoint `POST /pos/sync` idempoten + rekonsiliasi konflik stok ("kenyataan fisik menang").
- Command center tipis: ringkasan stok, Days of Inventory + alert, anomali distribusi.
- UI demo minimal (M5), deploy opsional (M6).

### Out of scope (JANGAN dikerjakan)

- Aplikasi kasir/offline client (IndexedDB/SQLite), cukup dijelaskan di dokumen.
- Ledger poin CRM/loyalty (hanya flag `loyaltyEligible` di response verify).
- Marketing attribution (Kasus 3) murni dokumen.
- Autentikasi/otorisasi penuh, user account, signature webhook payment, payment gateway asli.
- Integrasi API marketplace asli, generate gambar QR, notifikasi, waitlist, multi-currency.
- Assignment serial per unit saat fulfillment order D2C (order bekerja di level kuantitas SKU).

## 3. Tech stack & struktur repo

Node.js 20+, JavaScript ESM, Express 4, PostgreSQL 13+ (dev lokal, owner sudah punya), `pg`, `zod`, `dotenv`, Vitest. Docker Compose hanya **opsional** untuk reviewer yang memakai Docker. (Detail aturan di `AGENTS.md`.)

```
.
├── AGENTS.md  PRD.md  README.md  ARCHITECTURE.md  PRODUCT_DEFENSE.md  DECISIONS.md
├── docker-compose.yml                 # OPSIONAL (untuk reviewer yang pakai Docker)
├── docker/init-test-db.sql            # OPSIONAL: membuat database mgmi_test di container
├── .env.example  .gitignore  package.json  vitest.config.js
├── db/migrations/001_init.sql         # skema lengkap (bagian 4)
├── scripts/migrate.js  scripts/seed.js
├── src/
│   ├── app.js            # createApp() -> express app (tanpa listen)
│   ├── server.js         # app.listen
│   ├── config.js         # semua tunable (bagian 9)
│   ├── db/pool.js  db/tx.js            # Pool + withTransaction (retry 40001/40P01 max 3x)
│   ├── lib/errors.js  lib/validate.js  lib/geo.js  lib/serial.js  lib/asyncHandler.js
│   ├── middleware/apiKey.js
│   └── modules/
│       ├── serial/     routes.js service.js repo.js stateMachine.js schemas.js
│       ├── inventory/  routes.js service.js repo.js schemas.js    # stok + order + payment
│       ├── pos-sync/   routes.js service.js repo.js schemas.js
│       └── command/    routes.js service.js repo.js
├── tests/
│   ├── setup.js                      # guard nama DB *_test, migrasi, truncate
│   ├── helpers.js                    # startServer(), fetch helper, factory data, assertInventoryConsistent()
│   ├── inventory.concurrency.test.js
│   ├── serial.test.js  stateMachine.test.js
│   ├── pos-sync.test.js
│   └── command.test.js
└── web/index.html                    # M5, vanilla HTML+JS, tanpa build step
```

**Akses & auth (prototype):** jika env `API_KEY` terisi, semua route wajib header `x-api-key` kecuali: `GET /health`, `POST /serials/verify`, dan file statis `web/`. Jika `API_KEY` kosong, auth mati (mode dev).

## 4. Skema database (`db/migrations/001_init.sql`)

Gunakan SQL persis seperti ini (boleh ditambah index, jangan melonggarkan constraint). `gen_random_uuid()` bawaan PG13+.

```sql
-- ===== Master =====
CREATE TABLE distributors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  region text NOT NULL,                          -- kode wilayah, mis. 'SURABAYA'
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  sku text PRIMARY KEY,
  name text NOT NULL,
  price_idr bigint NOT NULL CHECK (price_idr >= 0),
  marketplace_safety_buffer int NOT NULL DEFAULT 0 CHECK (marketplace_safety_buffer >= 0)
);

CREATE TABLE locations (                         -- lokasi milik sendiri: gudang pusat, hub, toko
  code text PRIMARY KEY,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('WAREHOUSE','HUB','STORE')),
  region text NOT NULL
);

-- ===== Stok (kuantitas per SKU per lokasi) =====
CREATE TABLE inventory (
  sku text NOT NULL REFERENCES products(sku),
  location_code text NOT NULL REFERENCES locations(code),
  available  int NOT NULL DEFAULT 0 CHECK (available  >= 0),
  reserved   int NOT NULL DEFAULT 0 CHECK (reserved   >= 0),
  quarantine int NOT NULL DEFAULT 0 CHECK (quarantine >= 0),
  min_stock  int NOT NULL DEFAULT 0 CHECK (min_stock  >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sku, location_code)
);

CREATE TABLE inventory_movements (               -- append-only audit trail
  id bigserial PRIMARY KEY,
  sku text NOT NULL,
  location_code text NOT NULL,
  from_bucket text NOT NULL CHECK (from_bucket IN ('EXTERNAL','AVAILABLE','RESERVED','QUARANTINE')),
  to_bucket   text NOT NULL CHECK (to_bucket   IN ('EXTERNAL','AVAILABLE','RESERVED','QUARANTINE')),
  qty int NOT NULL CHECK (qty > 0),
  reason text NOT NULL,   -- RECEIVE | RESERVE | RELEASE | FULFILL | POS_SALE | SHIP_DISTRIBUTOR | QUARANTINE | UNQUARANTINE | POS_DISCREPANCY
  ref_type text, ref_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_movements_sku_loc_time_idx ON inventory_movements (sku, location_code, created_at);

-- ===== Serialisasi =====
CREATE TABLE batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code text NOT NULL UNIQUE,
  sku text NOT NULL REFERENCES products(sku),
  quantity int NOT NULL CHECK (quantity > 0),
  produced_at timestamptz NOT NULL DEFAULT now(),
  received_at timestamptz,
  received_location text REFERENCES locations(code)
);

CREATE TABLE pallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  batch_id uuid NOT NULL REFERENCES batches(id),
  distributor_id uuid REFERENCES distributors(id),   -- terisi saat pallet dialokasikan/dikirim ke distributor
  shipped_at timestamptz
);

CREATE TABLE cartons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  pallet_id uuid NOT NULL REFERENCES pallets(id),
  batch_id uuid NOT NULL REFERENCES batches(id)
);
CREATE INDEX cartons_pallet_idx ON cartons (pallet_id);

CREATE TABLE units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  serial text NOT NULL UNIQUE,                        -- format MG-XXXX-XXXX-XXXX (lihat 5.1)
  batch_id uuid NOT NULL REFERENCES batches(id),
  carton_id uuid NOT NULL REFERENCES cartons(id),
  sku text NOT NULL REFERENCES products(sku),
  status text NOT NULL DEFAULT 'PRODUCED'
    CHECK (status IN ('PRODUCED','IN_WAREHOUSE','DISTRIBUTED','SOLD','CONSUMER_VERIFIED')),
  location_code text REFERENCES locations(code),      -- NULL saat berada di luar sistem (distributor)
  sold_at timestamptz,
  sold_channel text,                                  -- POS | DISTRIBUTOR_RETAIL | ...
  verified_at timestamptz,
  verified_device_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX units_carton_idx ON units (carton_id);
CREATE INDEX units_status_idx ON units (status);

CREATE TABLE unit_status_history (
  id bigserial PRIMARY KEY,
  unit_id uuid NOT NULL REFERENCES units(id),
  from_status text,
  to_status text NOT NULL,
  actor text NOT NULL,                                -- 'system' | 'pos:<deviceId>' | 'consumer:<deviceId>' | 'admin'
  note text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX unit_status_history_unit_idx ON unit_status_history (unit_id, occurred_at);

CREATE TABLE scan_events (
  id bigserial PRIMARY KEY,
  unit_id uuid REFERENCES units(id),                  -- NULL jika serial tidak dikenal
  serial_input text NOT NULL,
  source text NOT NULL CHECK (source IN ('CONSUMER','TEST_BUY','POS','AUDIT')),
  result text NOT NULL,                               -- hasil verify (bagian 5.1)
  reasons jsonb NOT NULL DEFAULT '[]',
  lat double precision,
  lng double precision,
  region text,                                        -- kode wilayah hasil derive/deklarasi, nullable
  location_source text CHECK (location_source IN ('GPS','IP','ADDRESS','DECLARED')),
  device_id text,
  scanned_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX scan_events_unit_time_idx ON scan_events (unit_id, scanned_at DESC);

-- ===== Order & payment =====
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text UNIQUE,                        -- NULL boleh banyak
  channel text NOT NULL CHECK (channel IN ('D2C','TOKOPEDIA','SHOPEE','TIKTOK')),
  external_order_id text,
  location_code text NOT NULL REFERENCES locations(code),   -- lokasi yang memenuhi order
  status text NOT NULL CHECK (status IN
    ('PENDING_PAYMENT','PAID','FULFILLED','EXPIRED','CANCELLED','CANCELLED_STOCK_CONFLICT','OVERSOLD_REFUND_REQUIRED')),
  status_reason text,
  reserve_expires_at timestamptz,                     -- hanya untuk PENDING_PAYMENT
  refund_required boolean NOT NULL DEFAULT false,
  total_amount bigint NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, external_order_id)
);
CREATE INDEX orders_expiry_idx ON orders (status, reserve_expires_at);

CREATE TABLE order_items (
  order_id uuid NOT NULL REFERENCES orders(id),
  sku text NOT NULL REFERENCES products(sku),
  qty int NOT NULL CHECK (qty > 0),
  unit_price_idr bigint NOT NULL CHECK (unit_price_idr >= 0),
  PRIMARY KEY (order_id, sku)
);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  payment_ref text NOT NULL UNIQUE,                   -- kunci idempotensi payment gateway
  amount bigint NOT NULL CHECK (amount >= 0),
  status text NOT NULL CHECK (status IN ('CAPTURED','REFUND_REQUIRED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ===== POS offline sync =====
CREATE TABLE pos_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id text NOT NULL,
  client_txn_id text NOT NULL,                        -- UUID dibuat di device kasir saat transaksi
  store_code text NOT NULL REFERENCES locations(code),
  occurred_at timestamptz NOT NULL,                   -- waktu transaksi di device
  received_at timestamptz NOT NULL DEFAULT now(),     -- waktu server memproses
  total_amount bigint NOT NULL CHECK (total_amount >= 0),
  payment_method text,
  payload jsonb NOT NULL,
  result jsonb,                                       -- snapshot hasil, dikembalikan saat duplikat
  UNIQUE (device_id, client_txn_id)                   -- KUNCI IDEMPOTENSI
);
```

`scripts/migrate.js`: runner sederhana. Buat tabel `schema_migrations(filename text primary key, applied_at timestamptz)`, jalankan file `db/migrations/*.sql` berurutan yang belum tercatat, masing-masing dalam satu transaksi.

## 5. Aturan bisnis per modul

### 5.1 Serial & anti-counterfeit

**Format serial:** `MG-` + 3 grup 4 karakter Crockford base32 dari `crypto.randomBytes` (60 bit acak), contoh `MG-7K3Q-ZB9D-4M2X`. Acak (bukan berurutan) supaya tidak bisa ditebak/di-enumerasi. Keunikan dijamin `UNIQUE`; bila bentrok saat bulk insert, generate ulang untuk baris yang bentrok. Verifikasi menormalisasi input (trim, uppercase).

**State machine status unit (satu arah, tanpa loncat, tanpa mundur):**

```
PRODUCED -> IN_WAREHOUSE -> DISTRIBUTED -> SOLD -> CONSUMER_VERIFIED
```

Satu pengecualian terdokumentasi: jalur **penjualan channel sendiri** (POS Ownstore) boleh `IN_WAREHOUSE -> SOLD` tanpa lewat `DISTRIBUTED`. Hanya boleh bila `actor` berawalan `pos:`. Implementasikan di `stateMachine.js` sebagai fungsi murni `canTransition(from, to, { ownChannel })` agar mudah di-unit-test. Semua perubahan status memakai compare-and-set dan menulis `unit_status_history` di transaksi yang sama.

**Aliran data pembuatan & pergerakan:**

| Endpoint                         | Perilaku                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /batches`                  | Body `{ sku, batchCode, quantity, unitsPerCarton, cartonsPerPallet }` (quantity maks 5000). Dalam 1 transaksi: buat batch, pallet, karton, unit (status `PRODUCED`) dengan bulk insert (`unnest`). 201 + ringkasan (jumlah pallet/karton/unit, contoh 3 serial, kode pallet). `batchCode` duplikat -> 409.                                                                                                                                                                                                        |
| `POST /batches/:id/receive`      | Body `{ locationCode }`. Hanya sekali (`UPDATE batches SET received_at=now() WHERE id=$1 AND received_at IS NULL`; 0 row -> 409 `ALREADY_RECEIVED`). Semua unit `PRODUCED -> IN_WAREHOUSE` + set `location_code`; upsert `inventory.available += quantity` (ledger `EXTERNAL->AVAILABLE`, reason `RECEIVE`).                                                                                                                                                                                                      |
| `POST /pallets/:code/ship`       | Body `{ distributorId }`. Lock pallet (`FOR UPDATE`), wajib `distributor_id IS NULL` (kalau tidak, 409). Semua unit pallet wajib `IN_WAREHOUSE` dan berada di 1 `location_code`; kalau tidak, 409 dan rollback. Update unit -> `DISTRIBUTED`, `location_code = NULL`; set `pallets.distributor_id`, `shipped_at`; kurangi `inventory.available` lokasi asal sebesar jumlah unit dengan guard `WHERE available >= n` (0 row -> 409 `INSUFFICIENT_STOCK`); ledger `AVAILABLE->EXTERNAL`, reason `SHIP_DISTRIBUTOR`. |
| `POST /units/:serial/transition` | Body `{ to, actor, note? }`. Validasi lewat state machine; eksekusi CAS. Edge tidak valid -> 409 `INVALID_TRANSITION` dengan `details: { from, to }` (from = status aktual terbaru). Konkurensi: 2 request transisi yang sama -> tepat 1 sukses.                                                                                                                                                                                                                                                                  |

**Verifikasi keaslian: `POST /serials/verify`** (publik).
Body: `{ serial, lat?, lng?, region?, locationSource?: 'GPS'|'IP'|'ADDRESS'|'DECLARED', deviceId? }`.

Langkah (semua dalam 1 transaksi, selalu menulis 1 baris `scan_events`):

1. Normalisasi serial; cari unit. Tidak ada -> result `UNKNOWN` (scan_event dengan `unit_id NULL`).
2. Tentukan `region`: pakai `region` eksplisit bila ada; jika ada lat/lng, derive via `lib/geo.js` (centroid terdekat dalam radius 150 km, selain itu `UNKNOWN`); jika tak ada keduanya, `NULL`. Lokasi pembeli **nullable dan hanya sinyal pendukung**, bukan dasar vonis tunggal.
3. Evaluasi aturan anomali terhadap `scan_events` sebelumnya untuk unit yang sama:
   - `IMPOSSIBLE_TRAVEL`: ada scan sebelumnya ber-lat/lng dan scan ini ber-lat/lng; jarak haversine >= `ANOMALY_MIN_DISTANCE_KM` (100) dan kecepatan implisit (jarak / selisih jam, selisih minimal 1 menit) >= `ANOMALY_MAX_SPEED_KMH` (900).
   - `DEVICE_SPREAD`: >= `ANOMALY_MAX_DEVICES_24H` (3) `device_id` berbeda memindai serial yang sama dalam 24 jam terakhir (termasuk scan ini).
4. Tentukan result dengan prioritas: `UNKNOWN` > `SUSPICIOUS` > berdasarkan status unit:
   - status < `SOLD` (`PRODUCED`/`IN_WAREHOUSE`/`DISTRIBUTED`) -> `NOT_YET_SOLD` (produk asli tapi belum terjual; **tidak boleh klaim**; ini sinyal scan di rak).
   - status `SOLD` -> coba CAS `SOLD -> CONSUMER_VERIFIED` (set `verified_at`, `verified_device_id`). Berhasil -> `AUTHENTIC`, `loyaltyEligible: true`. 0 row -> baca ulang status -> `ALREADY_VERIFIED`.
   - status `CONSUMER_VERIFIED` -> `ALREADY_VERIFIED`.
   - Bila `SUSPICIOUS`, **jangan** lakukan klaim.
5. Response 200: `{ serial, result, loyaltyEligible, reasons: [...], product?: { sku, name } }`. **Jangan bocorkan** status internal, distributor, pallet ke konsumen.

Invariant: klaim hanya sekali per unit. 10 verify bersamaan pada unit `SOLD` -> tepat 1 `AUTHENTIC`, sisanya `ALREADY_VERIFIED`.

**Trace (admin): `GET /serials/:serial/trace`** -> `{ serial, sku, status, batch:{code}, carton:{code}, pallet:{code}, distributor:{id,name,region}|null, history:[...], scans:[20 terbaru] }`. Ini inti jawaban Kasus 1 (unit -> karton -> pallet -> distributor).

**Test-buy (admin): `POST /investigations/test-buy`**
Body `{ serial, foundRegion, marketplace, observedPriceIdr, listingUrl?, note? }`. Simpan `scan_events` (source `TEST_BUY`, region = `foundRegion`, location_source `DECLARED`, metadata berisi marketplace/harga/url/note). Response: trace + `expectedRegion` (region distributor pemilik pallet), `foundRegion`, dan `leakVerdict`: `REGION_MISMATCH` (wilayah temuan berbeda dari alokasi, bukan pelanggaran terkonfirmasi), `NO_MISMATCH`, atau `NOT_ALLOCATED` (pallet belum punya distributor).

### 5.2 Stok, order, payment

Stok dilacak per `(sku, location_code)` dengan bucket `available` (siap dijual), `reserved` (ditahan untuk order), `quarantine` (bermasalah). Stok di distributor tidak dilacak (di luar sistem).

**Primitif stok (di `inventory/repo.js`), semua atomik:**

```sql
-- reserve
UPDATE inventory SET available = available - $3, reserved = reserved + $3, updated_at = now()
WHERE sku = $1 AND location_code = $2 AND available >= $3;           -- rowCount 1 = sukses, 0 = stok kurang
-- release (reserved -> available)
UPDATE inventory SET reserved = reserved - $3, available = available + $3, updated_at = now()
WHERE sku = $1 AND location_code = $2 AND reserved >= $3;
-- fulfill (reserved keluar sistem)
UPDATE inventory SET reserved = reserved - $3, updated_at = now()
WHERE sku = $1 AND location_code = $2 AND reserved >= $3;
-- quarantine / unquarantine analog (available <-> quarantine) dengan guard bucket asal
```

Setiap pemanggilan primitif menulis `inventory_movements` (helper `moveStock`).

**Order D2C: `POST /orders`**
Body: `{ channel, externalOrderId?, locationCode?, items: [{ sku, qty }], alreadyPaid?: boolean }` + header opsional `Idempotency-Key`. `locationCode` default `CENTRAL_WH`. `items` maks 20, `sku` tidak boleh duplikat dalam 1 order.

Alur (1 transaksi):

1. Idempotensi: bila ada `Idempotency-Key` atau `(channel, externalOrderId)`, `INSERT ... ON CONFLICT DO NOTHING RETURNING id`. Bila tidak ada row dikembalikan, ambil order yang sudah ada dan kembalikan **200** dengan `idempotentReplay: true` (bukan buat order baru).
2. **Expiry malas:** sebelum menyentuh inventory, jalankan `expireReservations` untuk `(sku, location)` item-item ini (lock order dulu, sesuai urutan lock di AGENTS.md).
3. Urutkan item berdasarkan `sku`; untuk tiap item jalankan **reserve atomik**. `rowCount = 0` -> stok habis.
4. **Channel `D2C`:** stok habis -> rollback semua, balas **409 `OUT_OF_STOCK`** dengan `details: { sku, requested }`. Sukses -> order `PENDING_PAYMENT`, `reserve_expires_at = now() + RESERVE_TTL_MINUTES`, **201**.
5. **Channel marketplace** (`TOKOPEDIA`/`SHOPEE`/`TIKTOK`): pembeli sudah bayar di platform, order tidak bisa ditolak di pintu. Wajib `externalOrderId`. Reserve berhasil -> order langsung `PAID` (tanpa expiry). Stok kurang -> gunakan `SAVEPOINT` agar reservasi parsial dibatalkan, lalu order tersimpan `OVERSOLD_REFUND_REQUIRED` dengan `refund_required = true` (201, ada `status`). Stok tidak berubah.

**Status order:**

```
PENDING_PAYMENT -> PAID -> FULFILLED
PENDING_PAYMENT -> EXPIRED                      (reservasi lewat TTL, stok dilepas)
PENDING_PAYMENT | PAID -> CANCELLED             (manual; PAID => refund_required=true)
PENDING_PAYMENT | PAID -> CANCELLED_STOCK_CONFLICT   (kalah dari penjualan fisik POS, bagian 5.3)
(marketplace) -> OVERSOLD_REFUND_REQUIRED
```

Semua transisi order memakai CAS: `UPDATE orders SET status=... WHERE id=$1 AND status IN (...)`.

| Endpoint                                  | Perilaku                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /orders/:id`                         | Order + items + payments.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `POST /orders/:id/pay`                    | Body `{ paymentRef, amount }`. Idempoten pada `paymentRef` (`payments.payment_ref UNIQUE`; replay mengembalikan hasil asli, tidak double-capture). CAS: `UPDATE orders SET status='PAID' WHERE id=$1 AND status='PENDING_PAYMENT' AND reserve_expires_at > now()`. Gagal karena order sudah `EXPIRED`/`CANCELLED*`/sudah `PAID` -> simpan payment `REFUND_REQUIRED`, set `orders.refund_required`, dan balas **409** (`RESERVATION_EXPIRED` atau `ORDER_NOT_PAYABLE`) dengan `refundRequired: true`. Payment `REFUND_REQUIRED` harus ikut ter-commit walau responnya 409. `amount` harus sama dengan `total_amount` (400 bila beda). |
| `POST /orders/:id/cancel`                 | CAS ke `CANCELLED` dari `PENDING_PAYMENT`/`PAID`; lepas reserved; bila sebelumnya `PAID` -> `refund_required=true`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `POST /orders/:id/fulfill`                | CAS `PAID -> FULFILLED`; `reserved -= qty` per item (ledger `RESERVED->EXTERNAL`, reason `FULFILL`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `POST /internal/jobs/expire-reservations` | Cari order `PENDING_PAYMENT` kadaluarsa (`ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED`), CAS ke `EXPIRED`, lepas reserved. Balas `{ expired: n }`. Dipanggil Vercel Cron / manual. **Tidak boleh ada `setInterval`.**                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET /inventory/:sku`                     | Per lokasi: `available, reserved, quarantine`, plus `atp` (= available) dan `marketplaceAtp` (= `max(0, available - marketplace_safety_buffer)`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `POST /inventory/quarantine`              | Body `{ sku, locationCode, qty, reason }`: pindah `available -> quarantine` atomik (`WHERE available >= qty`). Kebalikannya `POST /inventory/release-quarantine`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

### 5.3 POS offline sync

Sisi device (kasir) **tidak dikodekan**, hanya dijelaskan di `ARCHITECTURE.md`: pola _outbox_ (tiap transaksi ditulis dulu ke DB lokal dengan `clientTxnId` UUID dan status `PENDING`, dikirim ulang sampai server membalas OK, lalu `SYNCED`). Stok yang dilihat kasir offline adalah snapshot terakhir, sehingga konflik (Kasus 4) bisa terjadi dan harus direkonsiliasi server.

**`POST /pos/sync`** (admin/API key)

```json
{
	"deviceId": "POS-JKT01-A",
	"storeCode": "STORE_JKT_01",
	"transactions": [
		{
			"clientTxnId": "8f2c...uuid",
			"occurredAt": "2026-12-02T10:15:00+07:00",
			"paymentMethod": "CASH",
			"totalAmount": 450000,
			"items": [
				{
					"sku": "SKU-NUTRI-001",
					"qty": 1,
					"unitPrice": 450000,
					"serials": ["MG-7K3Q-ZB9D-4M2X"]
				}
			]
		}
	]
}
```

Batch maks 200 transaksi. **Tiap transaksi diproses dalam transaksi DB sendiri** sehingga satu transaksi bermasalah tidak menggagalkan yang lain. Response 200: `{ results: [{ clientTxnId, status, ... }] }` dengan `status`:

- `ACCEPTED`: diproses baru. Sertakan `stockAdjustments`, `serialIssues`, `conflicts`.
- `DUPLICATE`: `(device_id, client_txn_id)` sudah pernah diproses. Kembalikan **`result` tersimpan yang sama persis** (tanpa efek samping lagi).
- `REJECTED`: gagal validasi (mis. `storeCode` tidak ada, `qty <= 0`), dengan `error`.

**Idempotensi (kunci penilaian):** per transaksi lakukan

```sql
-- ATOMIC: UNIQUE (device_id, client_txn_id) membuat insert kedua menunggu commit pertama lalu tidak menghasilkan row
INSERT INTO pos_transactions (device_id, client_txn_id, store_code, occurred_at, total_amount, payment_method, payload)
VALUES (...) ON CONFLICT (device_id, client_txn_id) DO NOTHING RETURNING id;
```

Tidak ada row -> baca `result` transaksi yang sudah ada -> `DUPLICATE`. Ada row -> proses efeknya lalu `UPDATE pos_transactions SET result = ...` **di transaksi yang sama**. Dengan begitu 5 request sync paralel untuk transaksi yang sama menghasilkan efek stok tepat sekali.

**Efek yang diterapkan per item (`applyPhysicalSale`), prinsip: kenyataan fisik menang** (barang sudah keluar dari rak, pelanggan toko tidak bisa ditarik kembali):

1. **Serial** (jika ada): CAS `UPDATE units SET status='SOLD', sold_at=$occurredAt, sold_channel='POS' ... WHERE serial=$1 AND status IN ('IN_WAREHOUSE','DISTRIBUTED') RETURNING`. Tulis `unit_status_history` (actor `pos:<deviceId>`). 0 row -> jangan gagalkan transaksi, catat `serialIssues`: `UNKNOWN_SERIAL` (kemungkinan palsu) atau `ALREADY_SOLD` (kemungkinan duplikasi/cloning). Penjualan tetap diterima karena fisiknya sudah terjadi.
2. **Stok toko**, dua jalur:
   - _Jalur cepat:_ baca inventory (tanpa lock). Bila `available >= qty`: `UPDATE inventory SET available = available - qty WHERE ... AND available >= qty`; bila `rowCount = 1`, selesai (ledger `AVAILABLE->EXTERNAL`, reason `POS_SALE`).
   - _Jalur konflik_ (available kurang, mis. unit terakhir sudah di-reserve order online): ikuti urutan lock **orders dulu**: `SELECT` order kandidat (`location_code = toko`, mengandung SKU, status `PENDING_PAYMENT` lalu `PAID`, urut `PENDING_PAYMENT` dulu kemudian `created_at DESC`) dengan `FOR UPDATE OF o`; baru lock baris inventory (`FOR UPDATE`) dan hitung ulang di dalam lock. `take = min(qty, available)`; sisa kebutuhan diambil dari order kandidat: order di-CAS ke `CANCELLED_STOCK_CONFLICT` (`refund_required = true` bila sebelumnya `PAID`), reserved-nya dibebaskan, bagian yang dipakai POS keluar sistem, kelebihan (bila qty order > kebutuhan) dikembalikan ke `available`. Catat tiap order di `conflicts: [{ orderId, previousStatus, action: 'CANCELLED_STOCK_CONFLICT', refundRequired }]`.
   - Bila setelah semua itu masih ada sisa (stok sistem memang tidak cukup): jangan error. Catat ledger `POS_DISCREPANCY` (`AVAILABLE->EXTERNAL` untuk qty yang dipotong, plus catatan selisih di `stockAdjustments`) dan tetap terima transaksi. Rekonsiliasi manusia menyusul.
3. Simpan hasil lengkap ke `pos_transactions.result`.

## 6. Invariant (harus selalu benar, harus dites)

| ID  | Invariant                                                                                                                                                                                                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1  | `available`, `reserved`, `quarantine` tidak pernah negatif (DB `CHECK`).                                                                                                                                                                                                      |
| I2  | Untuk setiap `(sku, location)`: `inventory.reserved` == jumlah `qty` item dari order berstatus `PENDING_PAYMENT` atau `PAID` di lokasi itu. Helper tes `assertInventoryConsistent()` memeriksa ini dan juga bahwa jumlah ledger per bucket cocok dengan nilai di `inventory`. |
| I3  | Status unit hanya berubah lewat edge valid state machine dan lewat CAS.                                                                                                                                                                                                       |
| I4  | Efek satu transaksi POS diterapkan paling banyak sekali per `(device_id, client_txn_id)`.                                                                                                                                                                                     |
| I5  | Efek satu `payment_ref` diterapkan paling banyak sekali.                                                                                                                                                                                                                      |
| I6  | Setiap mutasi stok punya baris `inventory_movements`.                                                                                                                                                                                                                         |
| I7  | Satu `Idempotency-Key` atau `(channel, externalOrderId)` menghasilkan paling banyak satu order.                                                                                                                                                                               |
| I8  | Satu unit hanya bisa di-klaim (`CONSUMER_VERIFIED`) sekali.                                                                                                                                                                                                                   |

## 7. Error codes

| HTTP | code                                                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `VALIDATION_ERROR`                                                                                                                     |
| 401  | `UNAUTHORIZED`                                                                                                                         |
| 404  | `NOT_FOUND`                                                                                                                            |
| 409  | `OUT_OF_STOCK`, `INSUFFICIENT_STOCK`, `INVALID_TRANSITION`, `ALREADY_RECEIVED`, `RESERVATION_EXPIRED`, `ORDER_NOT_PAYABLE`, `CONFLICT` |

Bentuk: `{ "error": { "code", "message", "details" } }`.

## 8. Command center (M4)

| Endpoint                                                          | Perilaku                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /command/inventory`                                          | Ringkasan per `sku` x `location`: available/reserved/quarantine + total per SKU.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `GET /command/days-of-inventory?sku=&locationCode=&windowDays=14` | `DOI = available / avgDailyOutflow`. Outflow = jumlah `inventory_movements` ke bucket `EXTERNAL` dengan reason `FULFILL`, `POS_SALE`, `SHIP_DISTRIBUTOR` dalam `windowDays`, dibagi `windowDays`. Bila outflow 0, `daysOfInventory = null`. `alert`: `CRITICAL` bila `DOI < DOI_CRITICAL_DAYS` (7) atau `available <= min_stock`; `LOW` bila `DOI < DOI_LOW_DAYS` (14); selain itu `OK`.                                                                                                          |
| `GET /command/distribution-anomalies` | Per distributor: `totalGeolocatedUnits` (unit unik dengan minimal satu scan source `CONSUMER`/`TEST_BUY`/`AUDIT`, region bukan NULL/`UNKNOWN`), `mismatchedUnits` (unit unik dengan minimal satu scan eligible berwilayah beda dari distributor, walaupun ada scan lain yang cocok), `mismatchRatio = mismatchedUnits / totalGeolocatedUnits` (0 jika sampel kosong), `regionMismatchTestBuys` (jumlah event test-buy `REGION_MISMATCH`, bukan jumlah unit atau pelanggaran terkonfirmasi). `flagged = totalGeolocatedUnits >= LEAK_MIN_SAMPLE (5) && mismatchRatio >= LEAK_RATIO_THRESHOLD (0.2)`. Urut rasio desc, UUID asc jika sama. Scan berulang tidak menambah sampel unit. |

`lib/geo.js`: `haversineKm(a, b)`, `nearestRegion(lat, lng)` dengan centroid: JAKARTA (-6.2088, 106.8456), BANDUNG (-6.9175, 107.6191), SEMARANG (-6.9667, 110.4167), SURABAYA (-7.2575, 112.7521), DENPASAR (-8.6705, 115.2126), MEDAN (3.5952, 98.6722), MAKASSAR (-5.1477, 119.4327). Radius maks 150 km, selain itu `UNKNOWN`.

## 9. Config (`src/config.js`, override via env)

| Key                                            | Default              |
| ---------------------------------------------- | -------------------- |
| `RESERVE_TTL_MINUTES`                          | 15                   |
| `ANOMALY_MIN_DISTANCE_KM`                      | 100                  |
| `ANOMALY_MAX_SPEED_KMH`                        | 900                  |
| `ANOMALY_MAX_DEVICES_24H`                      | 3                    |
| `LEAK_MIN_SAMPLE`                              | 5                    |
| `LEAK_RATIO_THRESHOLD`                         | 0.2                  |
| `DOI_CRITICAL_DAYS`                            | 7                    |
| `DOI_LOW_DAYS`                                 | 14                   |
| `DEFAULT_FULFILLMENT_LOCATION`                 | `CENTRAL_WH`         |
| `PORT`                                         | 3000                 |
| `DATABASE_URL`, `TEST_DATABASE_URL`, `API_KEY` | lihat `.env.example` |

`.env.example`:

```
DATABASE_URL=postgres://mgmi:mgmi@localhost:5432/mgmi
TEST_DATABASE_URL=postgres://mgmi:mgmi@localhost:5432/mgmi_test
PORT=3000
API_KEY=
```

## 10. Seed data (`npm run seed`, idempoten)

- Distributor: `Surabaya Jaya` (SURABAYA), `Jakarta Prima` (JAKARTA), `Bandung Makmur` (BANDUNG).
- Produk: `SKU-NUTRI-001` "MGMI Functional Blend 500g" (Rp450.000, safety buffer 2).
- Lokasi: `CENTRAL_WH` (WAREHOUSE, JAKARTA), `HUB_SBY` (HUB, SURABAYA), `STORE_JKT_01` (STORE, JAKARTA).
- Batch `BATCH-DEMO-001`: 120 unit, 12 unit/karton, 5 karton/pallet (2 pallet), diterima ke `CENTRAL_WH`. Satu batch kecil terpisah (10 unit) diterima ke `STORE_JKT_01` untuk demo POS.
- Pallet pertama dikirim ke `Surabaya Jaya`. Satu unit dari pallet itu di-test-buy dengan `foundRegion: JAKARTA` agar demo leak terlihat.
- Cetak ke console: contoh serial per status, id distributor, kode pallet, dan curl contoh.

## 11. Milestone

> Aturan umum tiap milestone: kerjakan hanya milestone yang diminta, jalankan seluruh test, laporkan sesuai format di `AGENTS.md`, lalu **STOP dan tunggu review owner**.

### M0: Setup & fondasi

**Tugas:** `package.json` (scripts: `dev`, `start`, `migrate`, `seed`, `test`), `docker-compose.yml` **opsional** (postgres:16, healthcheck, dua database `mgmi` dan `mgmi_test` via `docker/init-test-db.sql`; buat filenya tapi **jangan dijalankan**, owner memakai Postgres lokal), `.env.example`, `.gitignore`, `vitest.config.js` (`fileParallelism: false`, `setupFiles`), `db/migrations/001_init.sql` (bagian 4), `scripts/migrate.js`, config, pool (`max: 10`), `withTransaction` (retry `40001`/`40P01` maks 3x), error classes + error middleware, `asyncHandler`, middleware API key, `GET /health`, `createApp()`, `tests/setup.js` (guard `_test`), `tests/helpers.js` (startServer pada port ephemeral, `truncateAll()`), file placeholder `PRODUCT_DEFENSE.md` (hanya heading, lihat di bawah), `DECISIONS.md`, `README.md` awal.
**Acceptance:** dengan Postgres lokal yang sudah punya dua database kosong (`mgmi`, `mgmi_test`) dan `.env` terisi, `npm i && npm run migrate && npm test` hijau dari clone bersih. README menjelaskan dua cara menyiapkan Postgres (lokal atau `docker compose up -d`). Test: health 200; guard menolak DB bernama tanpa `_test`; migrasi idempoten (dijalankan 2x tanpa error).

### M1: Inventory & Order (bobot terbesar, 25%)

**Tugas:** semua dari 5.2 (reserve/release/fulfill/quarantine, `POST /orders` dengan idempotensi + marketplace + SAVEPOINT, `pay`, `cancel`, `fulfill`, expiry malas + endpoint job, `GET /inventory/:sku`), helper `moveStock`, `assertInventoryConsistent()`.
**Test wajib (`tests/inventory.concurrency.test.js`, konkurensi nyata dengan `Promise.all` + fetch):**

1. Stok 1, **10 order paralel** qty 1 -> tepat 1 `201`, 9 `409 OUT_OF_STOCK`; `available=0`, `reserved=1`.
2. Stok 5, 20 order paralel qty 1 -> tepat 5 sukses; `available=0`, `reserved=5`.
3. Stok 10, order paralel dengan qty acak 1-3 -> total reserved tidak pernah > 10 dan I2 konsisten.
4. `Idempotency-Key` sama dikirim 5x paralel -> tepat 1 order di DB, semua respons merujuk order yang sama.
5. Reservasi kadaluarsa (set `reserve_expires_at` ke masa lalu): order baru dapat unit itu setelah expiry; **pay terlambat** pada order lama -> `409 RESERVATION_EXPIRED`, payment `REFUND_REQUIRED`, `refund_required=true`, stok tidak berubah.
6. `pay` dengan `paymentRef` sama 3x paralel -> 1 payment `CAPTURED`, efek sekali.
7. Dua order multi-item dengan urutan item berlawanan (A,B vs B,A) dikirim paralel berulang -> tidak ada `500`/deadlock yang bocor ke client (hanya 201/409).
8. Marketplace: `externalOrderId` duplikat paralel -> 1 order. Marketplace oversold -> order `OVERSOLD_REFUND_REQUIRED`, stok tidak berubah.
9. Siklus: order -> pay -> fulfill -> stok akhir benar; cancel PAID -> reserved dilepas + `refund_required`.
10. `assertInventoryConsistent()` dipanggil di akhir setiap test di atas.

### M2: Serial & Anti-counterfeit (15%)

**Tugas:** `lib/serial.js`, `lib/geo.js`, `stateMachine.js`, semua endpoint 5.1 (`POST /batches`, `/batches/:id/receive`, `/pallets/:code/ship`, `/units/:serial/transition`, `POST /serials/verify`, `GET /serials/:serial/trace`, `POST /investigations/test-buy`).
**Test wajib:**

1. `stateMachine.test.js` (unit test murni): semua edge valid diterima; semua edge lain ditolak (loncat, mundur, sama->sama); pengecualian `ownChannel`.
2. Siklus penuh via API: batch -> receive -> ship -> SOLD -> verify; tiap langkah menulis `unit_status_history`.
3. Transisi tidak valid -> `409 INVALID_TRANSITION`; 2 transisi identik paralel -> tepat 1 sukses.
4. Matriks verify: serial tidak dikenal -> `UNKNOWN`; unit `DISTRIBUTED` -> `NOT_YET_SOLD` dan **tidak** berubah status; unit `SOLD` -> `AUTHENTIC` lalu verify ulang -> `ALREADY_VERIFIED`.
5. **10 verify paralel** pada unit `SOLD` -> tepat 1 `AUTHENTIC`, sisanya `ALREADY_VERIFIED` (I8).
6. `IMPOSSIBLE_TRAVEL`: scan Jakarta lalu scan Surabaya 5 menit kemudian -> `SUSPICIOUS` + reason, dan **tidak** klaim. `DEVICE_SPREAD`: 3 device berbeda -> `SUSPICIOUS`.
7. Trace: unit -> karton -> pallet -> distributor benar. Test-buy dengan region beda -> `REGION_MISMATCH`; region sama -> `NO_MISMATCH`.
8. `ship` pallet: stok `available` lokasi asal berkurang sebesar jumlah unit; ship 2x -> 409; `receive` 2x -> 409.
9. `haversineKm` dan `nearestRegion` (unit test kecil).

### M3: POS Sync (10%)

**Tugas:** `POST /pos/sync` sesuai 5.3 lengkap (idempotensi, serial CAS, jalur cepat + jalur konflik, discrepancy).
**Test wajib (`tests/pos-sync.test.js`):**

1. Kirim batch yang **sama 2x** -> respons kedua `DUPLICATE` dengan `result` identik; stok toko berkurang **sekali**; unit `SOLD` sekali.
2. Batch yang sama **5x paralel** -> tepat 1 `ACCEPTED`, 4 `DUPLICATE`, efek sekali.
3. Satu transaksi `REJECTED` (storeCode salah) tidak menggagalkan transaksi lain dalam batch.
4. **Kasus 4 (split-brain):** stok toko 1; order online mereservasi unit itu (`PENDING_PAYMENT`); POS sync menjual unit yang sama -> `ACCEPTED`, order online -> `CANCELLED_STOCK_CONFLICT` (`refund_required=false`); ulangi dengan order `PAID` -> `refund_required=true`; `available` tidak negatif; I2 konsisten.
5. Serial tak dikenal / sudah SOLD pada POS -> transaksi diterima, `serialIssues` terisi.
6. Stok sistem 0 dan tidak ada order untuk dikorbankan -> transaksi diterima, ledger `POS_DISCREPANCY` tercatat, `available` tetap 0.

### M4: Command Center (tipis)

**Tugas:** tiga endpoint bagian 8.
**Test:** DOI benar untuk data movement yang diketahui; alert `OK/LOW/CRITICAL` di tiga kondisi; `outflow = 0 -> null`; distributor dengan >= 20% mismatch dan sampel unit unik >= 5 ber-`flagged: true`, sampel unit unik < 5 tidak di-flag; satu unit dengan 10 scan mismatch tidak di-flag, lima unit berbeda mismatch di-flag; urutan hasil.

### M5: UI demo minimal (hanya setelah owner bilang dokumen beres)

**Tugas:** `web/index.html` vanilla (tanpa build step), disajikan `express.static`. Maks ~1 jam kerja, tampilan sederhana tapi rapi. Tiga panel:

1. **Verifikasi serial:** input serial (+ pilihan region opsional), tombol Verify, tampilkan result dan reasons.
2. **Simulasi race:** pilih SKU + stok awal 1, tombol "Tembak 10 order bersamaan" yang memanggil `POST /orders` 10x dengan `Promise.all`; tampilkan berapa sukses/gagal dan angka `available/reserved` setelahnya.
3. **Simulasi POS sync:** tombol "Kirim batch yang sama 2x"; tampilkan `ACCEPTED` vs `DUPLICATE` dan stok sebelum/sesudah.
   Ada field input `x-api-key` bila `API_KEY` aktif. Tambahkan juga halaman ringkas hasil `/command/*` (tabel sederhana).
   **Acceptance:** `npm run seed && npm run dev`, buka `http://localhost:3000`, ketiga demo berjalan.

### M6 (opsional): Deploy Vercel + Neon

**Hanya bila ada waktu.** README tetap harus berjalan lokal tanpa akun Neon/Vercel.
**Tugas:** `api/index.js` yang mengekspor `createApp()`, `vercel.json` (rewrite semua path ke function, jadwalkan cron ke `/internal/jobs/expire-reservations`), `DATABASE_URL` memakai connection string **pooled** Neon, pool kecil (`max` 3-5) saat serverless, hindari fitur session-level (advisory lock session). Jalankan migrasi ke DB Neon dari lokal (`npm run migrate`). **Jangan** menjalankan test suite ke DB deploy (guard `_test` sudah mencegah).
**Acceptance:** `GET <url>/health` 200 dan satu alur verify berjalan di URL deploy.

### Dokumen (dikerjakan owner, bukan Codex)

`PRODUCT_DEFENSE.md` placeholder berisi heading saja:

```
# Product Defense
## Kasus 1: Distribusi & Logistik (Gray-Market Diversion)
## Kasus 2: CRM & Loyalty (Poin Reward & Anti-Fraud Scan)
## Kasus 3: Marketing (Leads-to-Purchase: Instagram ke Indomaret)
## Kasus 4: POS Ownstore (Offline-First & Split-Brain Stok)
## Trade-off & Batasan Sistem
## Metrik Bisnis
```

`ARCHITECTURE.md`: dibuat Codex **hanya atas permintaan owner setelah M5**, dari kode nyata (diagram Mermaid komponen + alur data, ERD, alasan Express/Postgres/raw SQL/modular monolith, pola outbox sisi device, catatan serverless).

## 12. Definisi selesai (keseluruhan)

- Setelah Postgres siap (lokal dengan dua database `mgmi` + `mgmi_test`, atau `docker compose up -d`), clone bersih -> `npm i`, `npm run migrate`, `npm test`, `npm run dev` jalan tanpa langkah lain.
- Semua test di M0-M4 hijau, termasuk test konkurensi.
- README menjelaskan setup, env, cara menjalankan test dan demo.
- `DECISIONS.md` mencatat keputusan penting. `PRODUCT_DEFENSE.md` ditulis owner.
