CREATE TABLE profile_accounts (
    account_id TEXT PRIMARY KEY NOT NULL,
    preferences TEXT NOT NULL CHECK (json_valid(preferences))
);
--> statement-breakpoint
CREATE TABLE profile_hands (
    account_id TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    site TEXT NOT NULL,
    hand_id TEXT NOT NULL,
    import_version INTEGER NOT NULL,
    record TEXT NOT NULL CHECK (json_valid(record)),
    PRIMARY KEY (account_id, sequence),
    UNIQUE (account_id, site, hand_id)
);
--> statement-breakpoint
CREATE TABLE profile_import_files (
    account_id TEXT NOT NULL,
    name TEXT NOT NULL,
    count INTEGER NOT NULL CHECK (count > 0),
    site TEXT NOT NULL,
    PRIMARY KEY (account_id, name)
);
