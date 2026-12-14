CREATE TABLE account_types (
  revision TEXT PRIMARY KEY,
  configuration TEXT NOT NULL,
  descriptor TEXT NOT NULL,
  created_seq INTEGER NOT NULL UNIQUE
);
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  revision INTEGER NOT NULL,
  product_revision TEXT NOT NULL REFERENCES account_types(revision),
  state TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_seq INTEGER NOT NULL UNIQUE
);
CREATE TABLE postings (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  sequence TEXT NOT NULL,
  transaction_type TEXT NOT NULL,
  value_date TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (account_id, ordinal)
);
CREATE INDEX postings_by_sequence ON postings (account_id, sequence);
CREATE TABLE operations (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  kind TEXT NOT NULL,
  value_date TEXT NOT NULL,
  action_date TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (account_id, ordinal)
);
CREATE TABLE previews (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('opening', 'action')),
  account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE,
  base_revision INTEGER,
  product_revision TEXT NOT NULL REFERENCES account_types(revision),
  view TEXT NOT NULL,
  applied_account_id TEXT,
  applied_revision INTEGER
);
CREATE TABLE workspace (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
