import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const folders = sqliteTable("folders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  parentId: integer("parent_id"),
  trashed: integer("trashed").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const files = sqliteTable("files", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  folderId: integer("folder_id"),
  blobKey: text("blob_key"),
  mime: text("mime").notNull(),
  size: integer("size").notNull().default(0),
  kind: text("kind").notNull().default("other"),
  tags: text("tags").notNull().default("[]"),
  description: text("description").notNull().default(""),
  starred: integer("starred").notNull().default(0),
  trashed: integer("trashed").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const googleFiles = sqliteTable("google_files", {
  driveId: text("drive_id").primaryKey(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull().default(0),
  modifiedAt: text("modified_at"),
  webViewLink: text("web_view_link"),
  isFolder: integer("is_folder").notNull().default(0),
  parents: text("parents").notNull().default("[]"),
  thumbnailUrl: text("thumbnail_url"),
});

export const googleFolderSync = sqliteTable("google_folder_sync", {
  parentId: text("parent_id").primaryKey(),
  message: text("message").notNull().default(""),
  syncedAt: integer("synced_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const googlePreviews = sqliteTable("google_previews", {
  driveId: text("drive_id").primaryKey(),
  status: text("status").notNull().default("pending"),
  message: text("message").notNull().default(""),
  mime: text("mime").notNull().default(""),
  blobKey: text("blob_key"),
  textContent: text("text_content"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const googleState = sqliteTable("google_state", {
  id: integer("id").primaryKey(),
  status: text("status").notNull().default("unknown"),
  quotaTotal: integer("quota_total"),
  quotaUsed: integer("quota_used"),
  message: text("message").notNull().default(""),
  syncedAt: integer("synced_at", { mode: "timestamp_ms" }),
});
