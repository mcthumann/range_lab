ALTER TABLE profile_import_files RENAME TO profile_import_files_legacy;
--> statement-breakpoint
CREATE TABLE profile_import_files (
    account_id TEXT NOT NULL,
    name TEXT NOT NULL,
    count INTEGER NOT NULL CHECK (count > 0),
    site TEXT NOT NULL,
    PRIMARY KEY (account_id, site, name)
);
--> statement-breakpoint
INSERT INTO profile_import_files (account_id, name, count, site)
SELECT account_id, name, count, site FROM profile_import_files_legacy;
--> statement-breakpoint
DROP TABLE profile_import_files_legacy;
