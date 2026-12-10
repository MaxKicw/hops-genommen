CREATE TABLE offers (
	id TEXT PRIMARY KEY,
	farmer_name TEXT NOT NULL,
	farmer_phone TEXT NOT NULL,
	region TEXT NOT NULL,
	variety TEXT NOT NULL,
	quantity_kg REAL NOT NULL,
	harvest_year INTEGER NOT NULL,
	form TEXT NOT NULL,
	price_idea_eur_per_kg REAL,
	created_at TEXT NOT NULL
);

CREATE TABLE matches (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	offer_id TEXT NOT NULL REFERENCES offers(id),
	buyer_name TEXT NOT NULL,
	country TEXT NOT NULL,
	channel TEXT NOT NULL,
	contact TEXT,
	reason TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'matched'
);

CREATE INDEX matches_offer_id ON matches(offer_id);
