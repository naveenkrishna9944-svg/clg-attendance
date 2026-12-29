CREATE TABLE `attendance_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` integer NOT NULL,
	`student_id` integer NOT NULL,
	`marked_at` text NOT NULL,
	`method` text NOT NULL,
	`status` text NOT NULL,
	`audit_note` text,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attendance_session_student_idx` ON `attendance_logs` (`session_id`,`student_id`);--> statement-breakpoint
CREATE TABLE `courses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`department` text NOT NULL,
	`semester` integer NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `courses_code_unique` ON `courses` (`code`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`course_id` integer NOT NULL,
	`session_date` text NOT NULL,
	`period` text NOT NULL,
	`starts_at` text NOT NULL,
	`grace_minutes` integer DEFAULT 10 NOT NULL,
	`require_nonce` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `students` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`roll_no` text NOT NULL,
	`name` text NOT NULL,
	`department` text NOT NULL,
	`semester` integer NOT NULL,
	`barcode_value` text NOT NULL,
	`qr_token` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `students_roll_no_unique` ON `students` (`roll_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `students_barcode_value_unique` ON `students` (`barcode_value`);--> statement-breakpoint
CREATE UNIQUE INDEX `students_qr_token_unique` ON `students` (`qr_token`);