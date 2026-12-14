ALTER TABLE account_types ADD COLUMN lineage TEXT;
ALTER TABLE account_types ADD COLUMN number INTEGER;
ALTER TABLE account_types ADD COLUMN base_revision TEXT;
ALTER TABLE account_types ADD COLUMN note TEXT;
CREATE UNIQUE INDEX account_types_lineage_number ON account_types (lineage, number);
