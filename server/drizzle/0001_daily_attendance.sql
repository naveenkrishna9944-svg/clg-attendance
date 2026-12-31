CREATE TABLE `daily_attendance` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`attendance_date` text NOT NULL,
	`student_id` integer NOT NULL,
	`marked_at` text NOT NULL,
	`method` text NOT NULL,
	`status` text NOT NULL,
	`audit_note` text,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `daily_attendance_date_student_idx` ON `daily_attendance` (`attendance_date`,`student_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `daily_attendance` (`attendance_date`,`student_id`,`marked_at`,`method`,`status`,`audit_note`)
SELECT s.`session_date`, al.`student_id`, al.`marked_at`, al.`method`, al.`status`, al.`audit_note`
FROM `attendance_logs` al
INNER JOIN `sessions` s ON s.`id` = al.`session_id`
ORDER BY al.`id`;
