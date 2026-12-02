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
