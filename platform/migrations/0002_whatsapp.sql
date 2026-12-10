-- Landwirte (eine Quelle pro Telefonnummer, Telefon und WhatsApp teilen sich den Eintrag)
CREATE TABLE farmers (
	id TEXT PRIMARY KEY,
	name TEXT,
	phone TEXT NOT NULL UNIQUE, -- E.164, z. B. +4915112345678
	-- none: nur angelegt | pending: Verbindungscode ausgegeben | opted_in: am Telefon zugestimmt
	-- connected: hat uns auf WhatsApp geschrieben | stopped: hat STOP gesendet
	whatsapp_status TEXT NOT NULL DEFAULT 'none',
	connect_code TEXT UNIQUE,
	last_inbound_at TEXT, -- letzte WhatsApp-Nachricht vom Landwirt (24-h-Fenster)
	created_at TEXT NOT NULL
);

ALTER TABLE offers ADD COLUMN source TEXT NOT NULL DEFAULT 'phone'; -- phone | whatsapp | api
ALTER TABLE offers ADD COLUMN farmer_id TEXT;
ALTER TABLE offers ADD COLUMN status TEXT NOT NULL DEFAULT 'open'; -- open | withdrawn
CREATE INDEX offers_farmer_id ON offers(farmer_id);

ALTER TABLE matches ADD COLUMN created_at TEXT;
ALTER TABLE matches ADD COLUMN updated_at TEXT;

-- Alles, was passiert: Grundlage für Benachrichtigungen und Dashboard
CREATE TABLE events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	type TEXT NOT NULL,
	farmer_id TEXT,
	offer_id TEXT,
	match_id INTEGER,
	message TEXT, -- Text, der an den Landwirt ging bzw. gehen sollte
	delivery TEXT NOT NULL DEFAULT 'none', -- none | whatsapp | dry_run | skipped | failed
	created_at TEXT NOT NULL
);
CREATE INDEX events_farmer_id ON events(farmer_id);
CREATE INDEX events_offer_id ON events(offer_id);

-- Jede WhatsApp-Nachricht rein und raus
CREATE TABLE wa_messages (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	farmer_id TEXT,
	phone TEXT NOT NULL,
	direction TEXT NOT NULL, -- in | out
	wa_message_id TEXT UNIQUE,
	kind TEXT NOT NULL, -- text | interactive | template | other
	body TEXT,
	status TEXT NOT NULL, -- received | sent | delivered | read | failed | dry_run
	error TEXT,
	created_at TEXT NOT NULL
);
CREATE INDEX wa_messages_phone ON wa_messages(phone);

-- Gesprächszustand im WhatsApp-Chat (Angebot Schritt für Schritt)
CREATE TABLE wa_sessions (
	phone TEXT PRIMARY KEY,
	state TEXT NOT NULL,
	draft TEXT NOT NULL DEFAULT '{}',
	updated_at TEXT NOT NULL
);
