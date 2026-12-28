CREATE TABLE IF NOT EXISTS portal_state (
  key TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  grade TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  grade_changes_used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS email_quota (
  day TEXT PRIMARY KEY,
  sent_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS weekly_packs (
  track TEXT NOT NULL,
  pack_index INTEGER NOT NULL,
  title TEXT NOT NULL,
  questions_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (track, pack_index)
);

CREATE TABLE IF NOT EXISTS event_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  caption TEXT NOT NULL,
  event_date TEXT NOT NULL DEFAULT '',
  image_data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS department_memories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL DEFAULT 'memories',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  event_date TEXT NOT NULL DEFAULT '',
  people TEXT NOT NULL DEFAULT '',
  image_data TEXT NOT NULL DEFAULT '',
  external_link TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT '',
  author_user_id INTEGER,
  author_grade TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS alumni_stories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_user_id INTEGER NOT NULL,
  author_name TEXT NOT NULL,
  author_grade TEXT NOT NULL DEFAULT 'Alumni',
  category TEXT NOT NULL DEFAULT 'Classroom & Teaching',
  title TEXT NOT NULL,
  story_text TEXT NOT NULL,
  images_json TEXT NOT NULL DEFAULT '[]',
  external_link TEXT NOT NULL DEFAULT '',
  reactions_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
