CREATE TABLE `feature_usage` (
	`feature` text PRIMARY KEY NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`last_used_at` text NOT NULL
);
