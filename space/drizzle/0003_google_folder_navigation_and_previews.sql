ALTER TABLE google_files ADD COLUMN parents TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE google_files ADD COLUMN thumbnail_url TEXT;
--> statement-breakpoint
CREATE TABLE google_folder_sync (
  parent_id TEXT PRIMARY KEY,
  message TEXT NOT NULL DEFAULT '',
  synced_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE google_previews (
  drive_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending',
  message TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL DEFAULT '',
  blob_key TEXT,
  text_content TEXT,
  updated_at INTEGER NOT NULL
);
