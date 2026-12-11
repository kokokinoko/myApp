CREATE TABLE `cards` (
	`id` text PRIMARY KEY NOT NULL,
	`oracle_id` text NOT NULL,
	`name` text NOT NULL,
	`printed_name` text,
	`lang` text NOT NULL,
	`set_code` text NOT NULL,
	`set_name` text NOT NULL,
	`rarity` text NOT NULL,
	`collector_number` text NOT NULL,
	`finishes` text NOT NULL,
	`image_uris` text,
	`artist` text
);
--> statement-breakpoint
CREATE INDEX `cards_oracle_id_idx` ON `cards` (`oracle_id`);--> statement-breakpoint
CREATE TABLE `collection_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`card_id` text NOT NULL,
	`finish` text NOT NULL,
	`quantity` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "collection_entries_quantity_check" CHECK("collection_entries"."quantity" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `collection_entries_card_id_finish_idx` ON `collection_entries` (`card_id`,`finish`);--> statement-breakpoint
CREATE TABLE `sync_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`last_synced_at` text,
	`remote_updated_at` text
);
