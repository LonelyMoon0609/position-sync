CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  platform TEXT NOT NULL,
  lat REAL,
  lng REAL,
  accuracy REAL,
  seen_at INTEGER,
  PRIMARY KEY (room_id, id)
);

CREATE TABLE IF NOT EXISTS positions (
  room_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  accuracy REAL NOT NULL,
  PRIMARY KEY (room_id, device_id, at),
  FOREIGN KEY (room_id, device_id) REFERENCES devices(room_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS positions_by_expiry ON positions(at);
