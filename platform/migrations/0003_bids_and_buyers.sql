-- Kundenkartei: Händler, Genossenschaft, Marktplätze, Brauereien
CREATE TABLE buyers (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	type TEXT NOT NULL,
	email TEXT,
	phone TEXT,
	city TEXT,
	country TEXT NOT NULL DEFAULT 'Germany',
	lat REAL,
	lon REAL,
	priority INTEGER NOT NULL DEFAULT 2,
	varieties TEXT NOT NULL DEFAULT '',
	notes TEXT,
	source TEXT NOT NULL DEFAULT 'kartei',
	external_id TEXT,
	active INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX buyers_external_id ON buyers(external_id) WHERE external_id IS NOT NULL;

-- Angebot: Status und geheimer Link für die Pflanzer-Ansicht
-- offers.status gibt es schon aus 0002 (open/withdrawn). Ab jetzt gilt: neu → angefragt → verkauft
UPDATE offers SET status = 'neu' WHERE status NOT IN ('neu', 'angefragt', 'verkauft');
ALTER TABLE offers ADD COLUMN farmer_token TEXT;
CREATE UNIQUE INDEX offers_farmer_token ON offers(farmer_token);
CREATE INDEX offers_farmer_phone ON offers(farmer_phone);

-- Match: Bezug zur Kartei, Link für das Gebot, das Gebot selbst
ALTER TABLE matches ADD COLUMN buyer_id TEXT REFERENCES buyers(id);
ALTER TABLE matches ADD COLUMN buyer_type TEXT;
ALTER TABLE matches ADD COLUMN token TEXT;
ALTER TABLE matches ADD COLUMN bid_eur_per_kg REAL;
ALTER TABLE matches ADD COLUMN bid_quantity_kg REAL;
ALTER TABLE matches ADD COLUMN bid_note TEXT;
ALTER TABLE matches ADD COLUMN bid_at TEXT;
CREATE UNIQUE INDEX matches_token ON matches(token);

-- Postausgang: jede SMS und Mail, auch im Trockenlauf
CREATE TABLE messages (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	offer_id TEXT REFERENCES offers(id),
	channel TEXT NOT NULL,
	to_addr TEXT NOT NULL,
	subject TEXT,
	body TEXT NOT NULL,
	status TEXT NOT NULL,
	error TEXT,
	created_at TEXT NOT NULL
);

CREATE INDEX messages_offer_id ON messages(offer_id);
