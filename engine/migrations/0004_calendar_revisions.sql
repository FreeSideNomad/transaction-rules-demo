CREATE TABLE calendar_revisions (
  revision TEXT PRIMARY KEY,
  lineage TEXT NOT NULL,
  number INTEGER NOT NULL,
  base_revision TEXT,
  body TEXT NOT NULL,
  created_seq INTEGER NOT NULL UNIQUE,
  UNIQUE (lineage, number)
);
ALTER TABLE account_types ADD COLUMN calendar_bindings TEXT;
