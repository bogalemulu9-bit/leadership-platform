# Database

PostgreSQL 16. The app creates and updates the database by itself: every change is a **migration** in `backend/src/db/migrations` (0001 to 0012), applied in order by `npm run db:migrate`, and automatically when the server starts. Never change tables by hand.

## Files in this folder

| File | What it is |
| --- | --- |
| `schema.sql` | The full schema (tables, indexes, row-level security policies), generated from the migrations. For reading and review; do not run it to install. |
| `local-init.sql` | Creates the `blp` user and the `blp` and `blp_test` databases on your own PC. The setup scripts run it for you. |
| `docker-init.sh` | The same for the server: Docker runs it once when the database is first created. |
| `restore.sh` | Restores a backup made by `deploy/backup.sh` on the server. |

## How the data is kept safe

- **One database, many banks.** Every bank table has a `bank_id` and **row-level security** (`ENABLE` and `FORCE`). Each request sets `app.bank_id`, `app.user_id` and `app.is_platform` inside its transaction (`withCtx` in `backend/src/db/knex.ts`), and PostgreSQL itself hides other banks' rows, even if the code has a mistake.
- The app connects as a **limited user** (`blp` on a PC, `blp_app` on the server): not a superuser, cannot bypass row-level security.
- Tables without row-level security hold no bank data: `device_tokens`, `knex_migrations`, `knex_migrations_lock`, `refresh_tokens`, `user_settings`. The app only reads them by the signed-in person's own ID.
- **Private by owner**: notes, staff records, personal appointments, private tasks and mail are only returned to their owner (admins included). Staff records are not written to the audit log and never sent to AI.
- **Secrets** (SMS keys, bot tokens, AI keys, mailbox passwords, Microsoft tokens) are encrypted with AES-256-GCM using `SECRETS_KEY`. Passwords and PINs are hashed with argon2.
- **No customer account numbers** are stored: inputs that look like account numbers are refused.

## Tables

Columns marked * are required. Most tables also have `id`, `bank_id`, `created_at` and `updated_at`; deleted rows keep a `deleted_at` date (soft delete).

### Banks, structure and people

**banks**: Each organisation on the platform (bank, government office, company or other: `org_type`): name, short code, colours, logo, time zone, status.  
`id` *, `name` *, `short_name` *, `logo_file_id`, `primary_color` *, `accent_color` *, `timezone` *, `status` *, `settings` *, `created_at` *, `updated_at` *

**bank_modules**: Which modules (tasks, letters, email…) are switched on for each bank.  
`bank_id` *, `module_key` *, `enabled` *

**role_labels**: What each organisation calls each standard position (for example "Customer Operation Manager", "Zone Head"), and whether it is hidden (not used there).  
`bank_id` *, `role_key` *, `label` *

**label_requests**: Requests from a Bank Admin to rename a role, answered by the Super Admin.  
`id` *, `bank_id` *, `role_key` *, `label` *, `reason`, `status` *, `requested_by` *, `decided_by`, `decided_at`, `created_at` *

**positions**: The organisation's own positions ("Deputy Zone Head"), each with the access of a standard position (`base_role`). A user's `position_id` points here; their access is always their `role_key`.  
`id` *, `bank_id` *, `name` *, `base_role` *, `sort_order` *, `created_at` *, `updated_at` *

**visitor_settings**: Visitors and reception settings of one organisation: who registers at the gate (`gate_device`), whether reception may book (`reception_can_book`), which SMS are sent and in which language, the SMS wording, and how many days names and phones are kept (`retention_days`, 30–365).  
`bank_id` *, `gate_device` *, `reception_can_book` *, `sms_appointment` *, `sms_queue` *, `sms_call_in` *, `sms_language` *, `sms_template_en`, `sms_template_am`, `retention_days` *, `updated_at` *

**visitor_case_types**: What visitors come for (Loan request, Complaint…), per organisation. Removed ones are switched off, not deleted.  
`id` *, `bank_id` *, `name` *, `sort_order` *, `active` *, `created_at` *

**visitor_visits**: One row per visitor per visit: who they came to see (`host_id`), who registered them, the appointment it matched, status (waiting, queued, called, in_meeting, done, redirected, rescheduled, declined, left), queue number and the time of each step. `private_note` is the leader's alone. After the retention period `name`, `phone`, `purpose`, `reason` and `private_note` are emptied and `anonymised_at` is set; the counts stay.  
`id` *, `bank_id` *, `unit_id`, `host_id` *, `registered_by`, `appointment_id`, `visit_date` *, `name`, `phone`, `case_type_id`, `purpose`, `party_size` *, `status` *, `queue_no`, `arrived_at` *, `accepted_at`, `called_at`, `started_at`, `ended_at`, `left_at`, `handled_by`, `reason`, `redirected_to`, `private_note`, `anonymised_at`, `created_at` *, `updated_at` *

**appointments** (Phase 10 columns): `visitor_name`, `visitor_phone`, `case_type_id`, `booked_by`, set when an assistant books a visitor. The gate sees only appointments that have a visitor.

**note_shares**: Who a note is shared with, by its owner: `can_edit` lets them change the text, agenda and decisions (not tags, pin, sharing or delete). Without a row here, only the owner can open a note.  
`note_id` *, `user_id` *, `bank_id` *, `can_edit` *, `shared_by`, `created_at` *

**notes** (Phase 11 columns): `source` (whose words, for example CEO), `attendees`, `agenda` (list), `decisions` (list), `edited_by`.

**contacts** (Phase 11): `kind` can now be `personal` (private to `owner_id`), with `organisation`, `tags`, `follow_up_on` and `follow_up_note`.

**ai_connections**: The AI services of an organisation, tried in order of `priority`. `config_enc` holds the provider, address, model and key, encrypted. `is_local`: the service runs on the organisation's own server, so text is sent without hiding names.  
`id` *, `bank_id` *, `name` *, `provider` *, `config_enc` *, `is_local` *, `priority` *, `enabled` *, `status`, `created_at` *, `updated_at` *

**ai_policy**: What the AI may do (`features`), the daily limit per person, and for each data area whether the AI may read it (`off`, `local`, `cloud`).  
`bank_id` *, `enabled` *, `features` *, `daily_limit` *, `data` *, `updated_at` *

**users.ai_data_off**: The data areas a person has switched off for the AI.

**people_settings**: Per organisation: how attendance is recorded (`attendance_methods`: phone, phone_location, supervisor, device_import), working days and hours, minutes before "late", the office radius, who approves leave (`manager` or `manager_then_hr`), the HR person, who sees profiles (`managers` or `everyone`), holidays.

**employee_profiles**: One per person: `employee_no` (unique per organisation, used by machine imports), `manager_id` (set by hand; otherwise the head of the office), `start_date`, `work_phone`, emergency contact, HR `note`.

**leave_types**, **leave_requests**, **leave_adjustments**: Types with days per year and extra days for every two years of service; requests with status (pending, pending_hr, approved, declined, cancelled) and the working days counted; days carried over or added by HR.

**attendance**: One row per person per day: check-in and check-out times, status (present, late, absent, leave, field, holiday), how it was recorded, and `at_office` (yes/no only: the phone's location is never stored).

**org_units** (Phase 13 columns): `latitude`, `longitude` of the office.

**kpi_definitions** (Phase 14 columns): `source` (manual, branch_data, visitors_served, tasks_on_time, attendance_rate), `aggregate` (sum, last, average), `description`; units can also be `days` and `score`. The branch dashboard and uploads use only `branch_data` KPIs.

**pms_settings**: Per organisation: evaluation `period` (quarter, half, year), `fiscal_start_month`, `results_weight` (the rest is behaviour), `entry` (self_then_manager or manager_only), `second_review`, rating `bands`, `behaviours`.

**pms_position_kpis**: The KPIs of a standard position (`role_key`) or an own position (`position_id`) with weights adding up to 100.

**pms_targets**, **pms_results**, **pms_evaluations**: Targets per person, KPI and period; monthly results (submitted, confirmed, returned); one evaluation per person and period with the self-review, the manager's behaviour ratings and comment, the scores, the rating, the employee's acknowledgement and the second-level review.

**projects**: A project of one organisation: name, goal, owner, unit, start and end dates, budget and money spent, priority and status (planned, active, on_hold, done, cancelled). Health (on track, at risk, late) is worked out when read, not stored.  
**project_members**, **project_milestones**, **project_updates**: The team; the milestones with due date and the time they were ticked; progress notes with an optional progress percentage and money spent. Project tasks are ordinary rows in `tasks` with `source_type = 'project'`.

**approval_types**: The request types of one organisation (Purchase request, Expense claim…): whether they have an amount, and `steps`, a JSON list of approval steps (`rule`: manager, next_manager, role with `roleKey`, person with `userId`; optional `minAmount`). Switched off, not deleted.  
**approval_requests**: One request: type, title, details, amount, who asked, status (pending, approved, rejected, returned, cancelled) and `round` (it goes up each time the request is sent again after it was sent back). `source_type`/`source_id` link it to a record of another module.  
**approval_steps**: The approvers of each round in order, each with status (waiting, pending, approved, rejected, returned), comment and time. Only one step is pending at a time.  
**approval_files**: Files attached to a request (private files in `files`).

**budget_settings**: Budget rules of one organisation: whether expenses need approval, who sets budgets (`admin` or `admin_and_heads`), the month the budget year starts, and the warning level in percent.  
**expense_categories**: The organisation's expense categories. Switched off, not deleted.  
**budget_lines**: One office's budget for one category and budget year (`FY2026` = the year starting in July 2026 when the year starts in July). An office's total includes the offices under it.  
**expenses**: One expense: office, category, budget year, amount, date, what it was for, who was paid, receipts (`receipt_ids`, private files), status (pending, approved, rejected, cancelled) and the approval request it went through (`approval_id`). Only approved expenses count as spent.

**asset_settings**: Asset rules of one organisation: who adds and changes assets (`admin` or `admin_and_heads`) and whether repairs with a cost need approval.  
**asset_categories**: The organisation's asset categories, each with how often it needs a service (`service_months`, empty for none).  
**assets**: One item: number (`tag`, unique per organisation, `A-00001` when not given), name, category, office, who holds it, status (in_use, in_store, under_repair, disposed, lost), condition (good, fair, poor, broken), serial, model, purchase date and cost, warranty and next service date.  
**asset_events**: The history of an item: added, edited, moved, given, returned, condition, service, fault, repair approved or rejected, repaired, disposed, note; with the cost where there is one, details (from/to) and the approval request of a repair.

**Removing list items (Phase 19)**: `visitor_case_types`, `leave_types`, `approval_types`, `expense_categories`, `asset_categories`, `kpi_definitions` and `document_types` have `archived_at`. Deleting an item that nothing uses removes the row; deleting one in use sets `archived_at` (hidden everywhere, kept for its records). Name uniqueness only counts items that are not archived. `bank_modules` has `label` and `description`: the organisation's own name and description of a module.

**document_settings**: Document library rules of one organisation: who publishes (`admin` or `admin_and_heads`) and whether readers are told about new documents.  
**document_types**: Kinds of document (Policy, Circular, Form…) with description, whether they need sign-off through Approvals, and whether readers must confirm.  
**documents**: One document: kind, title, description, reference number, owning office, readers (`audience` all / units / roles with `unit_ids` or `role_keys`), must confirm, status (draft, pending, published, archived), current `version`, dates in force and for review, tags, and the sign-off request.  
**document_versions**: Each uploaded file of a document, with its version number and what changed.  
**document_reads**: Who opened which version and when they confirmed reading it.

**complaint_settings**: Complaints and incidents rules of one organisation: days to resolve a complaint and an incident, whether overdue cases are escalated, the customer SMS and its wording.  
**case_categories**: Categories of complaint and of incident, with description, their own days to resolve (empty = the organisation's rule) and whether cases in them are confidential. Archived when deleted while in use.  
**cases**: One complaint or incident: kind, number (unique per organisation), category, title, details, office, customer name and phone (complaints only; no account numbers), how it came in, severity, status (open, in_progress, resolved, closed), confidential, handler, deadline, resolution, when resolved and when escalated, who recorded it.  
**case_events**: The history of a case: recorded, started, given to, resolved, closed, opened again, escalated, severity, note, SMS sent (number masked).

**kb_settings**: Knowledge base rules of one organisation: who writes (`everyone`, `heads`, `admin`) and whether staff articles are reviewed before they are published.  
**kb_topics**: Topics of the knowledge base, with description. Archived when deleted while in use.  
**kb_articles**: One article: topic, kind (answer, guide, lesson), title, text, tags, status (draft, review, published, archived), author and their office, who reviewed it and their comment, counts of readers and of helpful / not helpful answers.  
**kb_feedback**: Each reader's "did this help?" (one per person, can be changed).  
**kb_views**: Who has opened an article (each reader counts once).
**guide_pages**: Pages of the in-app user guide per organisation: module, title, description, steps, picture (standard or uploaded), roles that see it, shown or hidden, order.  
**guide_state**: When the standard guide was first copied in for the organisation.  

**org_level_labels**: What each bank calls each level of its structure (Region, Area, Branch…).  
`bank_id` *, `level` *, `label` *

**org_units**: The bank structure as a tree (ltree path): regions, areas, branches with codes.  
`id` *, `bank_id` *, `parent_id`, `level` *, `name` *, `code`, `path` *, `is_active` *, `created_at` *, `updated_at` *

**users**: People who sign in: name, email, role, unit, password and PIN hashes, status.  
`id` *, `bank_id`, `org_unit_id`, `role_key` *, `full_name` *, `email` *, `phone`, `password_hash` *, `pin_hash`, `failed_pins` *, `must_change_password` *, `failed_logins` *, `locked_until`, `status` *, `last_login_at`, `created_at` *, `updated_at` *

**user_settings**: Each person's own settings: theme, text size, language, calendar, notification choices, email signature.  
`user_id` *, `theme` *, `font_size` *, `layout` *, `home_order` *, `notification_prefs` *, `photo_file_id`, `email_signature`, `updated_at` *, `last_summary_on`, `language` *, `calendar` *

**assistant_links**: Which assistant drafts letters and emails for which leader.  
`bank_id` *, `assistant_id` *, `principal_id` *, `created_at` *

### Sign-in and devices

**refresh_tokens**: Sign-in sessions (hashed refresh tokens), one per device.  
`id` *, `user_id` *, `token_hash` *, `device_info`, `expires_at` *, `revoked_at`, `created_at` *

**device_tokens**: Phones that receive push alerts (Expo push tokens).  
`id` *, `user_id` *, `platform` *, `push_token` *, `last_seen_at` *, `created_at` *

**oauth_states**: Microsoft 365 sign-ins in progress (ten minutes, used once).  
`state` *, `bank_id` *, `user_id` *, `verifier` *, `created_at` *

### Daily work

**tasks**: To-dos and assigned tasks: title, who, due date, status, priority, links to directives or findings.  
`id` *, `bank_id` *, `org_unit_id`, `created_by` *, `assignee_id` *, `is_private` *, `title` *, `note`, `due_date` *, `priority` *, `status` *, `source_type`, `source_id`, `completed_at`, `created_at` *, `updated_at` *, `deleted_at`

**task_comments**: Updates and comments on a task.  
`id` *, `bank_id` *, `task_id` *, `author_id` *, `body`, `file_id`, `new_status`, `created_at` *

**appointments**: Personal and work appointments with reminders.  
`id` *, `bank_id` *, `owner_id` *, `title` *, `type` *, `starts_at` *, `ends_at`, `place`, `people`, `agenda` *, `reminder_minutes`, `external_ref`, `created_at` *, `updated_at` *, `deleted_at`, `reminded_at`

**notes**: Private notes and meeting notes (owner-only).  
`id` *, `bank_id` *, `owner_id` *, `type` *, `title`, `body` *, `tags` *, `pinned` *, `appointment_id`, `search`, `created_at` *, `updated_at` *, `deleted_at`

**contacts**: Head Office contacts and VIP contacts (with SMS consent).  
`id` *, `bank_id` *, `kind` *, `name` *, `phone` *, `title`, `department`, `email`, `note`, `consent_at`, `consent_method`, `opted_out_at`, `created_by` *, `created_at` *, `updated_at` *, `deleted_at`

**directives**: Instructions from Head Office with due dates and who is responsible.  
`id` *, `bank_id` *, `org_unit_id` *, `created_by` *, `title` *, `from_name` *, `due_date` *, `memo_number`, `assignee_id`, `status` *, `note`, `file_id`, `completed_at`, `created_at` *, `updated_at` *, `deleted_at`

**report_schedules**: Recurring reports to send to Head Office (weekly, monthly, quarterly).  
`id` *, `bank_id` *, `owner_id` *, `name` *, `recipient`, `repeat` *, `day`, `start_date` *, `is_active` *, `created_at` *, `updated_at` *

**report_occurrences**: Each due date of a scheduled report and whether it was sent.  
`id` *, `bank_id` *, `schedule_id` *, `due_date` *, `submitted_at` *, `submitted_by` *, `file_id`

**staff_records**: Private records about staff (mistakes, good work, warnings). Owner-only; never sent to AI.  
`id` *, `bank_id` *, `author_id` *, `employee_user_id`, `employee_name` *, `type` *, `what_happened` *, `event_date` *, `action_taken`, `follow_up_date`, `evidence_file_id`, `status` *, `created_at` *, `updated_at` *, `deleted_at`

### Letters

**letters**: Letters from draft to signed: recipient, subject, body, memo number, PDF, verify code.  
`id` *, `bank_id` *, `org_unit_id`, `signer_id` *, `drafter_id` *, `language` *, `recipient_name` *, `recipient_title`, `recipient_org`, `recipient_address`, `subject` *, `body` *, `cc`, `their_ref`, `enclosures`, `status` *, `memo_number`, `letter_date`, `signer_name`, `signer_title`, `verify_code`, `pdf_file_id`, `pdf_sha256`, `submitted_at`, `signed_at`, `withdrawn_at`, `withdraw_reason`, `created_at` *, `updated_at` *, `deleted_at`

**letter_events**: History of each letter: submitted, comments, changes asked, signed, withdrawn.  
`id` *, `bank_id` *, `letter_id` *, `author_id` *, `kind` *, `body`, `created_at` *

**letter_shares**: Share links for signed letters, with expiry and view counts.  
`id` *, `bank_id` *, `letter_id` *, `token_hash` *, `created_by` *, `expires_at`, `revoked_at`, `view_count` *, `last_viewed_at`, `created_at` *

**signer_profiles**: Each signer's name and title on letters, signature, stamp, letterhead and memo-number format.  
`user_id` *, `bank_id` *, `name_on_letter`, `title_on_letter`, `title_on_letter_am`, `signature_file_id`, `stamp_file_id`, `letterhead_file_id`, `letterhead_top` *, `memo_prefix` *, `memo_format` *, `closing_en` *, `closing_am` *, `updated_at` *

**memo_counters**: The next memo number per signer and year.  
`bank_id` *, `user_id` *, `period` *, `last_seq` *

### Branches

**kpi_definitions**: Branch KPIs the bank tracks (deposits, loans, NPL…) and their thresholds.  
`id` *, `bank_id` *, `key` *, `label` *, `unit` *, `higher_is_better` *, `sort_order` *, `is_active` *

**kpi_values**: Weekly plan and actual per branch and KPI (from the uploaded Excel file).  
`bank_id` *, `upload_id`, `org_unit_id` *, `kpi_id` *, `period_date` *, `plan`, `actual`

**upload_mappings**: Column names in the bank's own Excel reports, mapped to the app's fields.  
`bank_id` *, `kind` *, `mapping` *

**uploads**: Uploaded weekly KPI and watchlist files, with the checked rows before import.  
`id` *, `bank_id` *, `kind` *, `file_id`, `file_name`, `period_date` *, `uploaded_by` *, `status` *, `row_count` *, `error_count` *, `errors` *, `parsed_rows` *, `imported_at`, `created_at` *

**checklist_templates**: The branch visit checklist of each bank.  
`id` *, `bank_id` *, `name` *, `items` *, `is_default` *, `updated_at` *

**visits**: Planned and done branch visits.  
`id` *, `bank_id` *, `org_unit_id` *, `visitor_id` *, `template_id`, `items` *, `planned_date` *, `status` *, `score`, `note`, `completed_at`, `created_at` *, `updated_at` *

**visit_answers**: Answers to each checklist item during a visit (OK, issue, not applicable).  
`visit_id` *, `bank_id` *, `item_key` *, `answer` *, `note`, `photo_file_id`

**audit_findings**: Findings from internal audit, the regulator or visits, followed to closure.  
`id` *, `bank_id` *, `org_unit_id` *, `created_by` *, `finding` *, `source` *, `severity` *, `responsible_id`, `due_date` *, `status` *, `closing_note`, `evidence_file_id`, `visit_id`, `closed_at`, `created_at` *, `updated_at` *, `deleted_at`

**key_customers**: Big depositors and borrowers to keep close (names only, never account numbers).  
`id` *, `bank_id` *, `org_unit_id` *, `owner_id` *, `name` *, `phone`, `relationship`, `last_contact_date`, `next_contact_date`, `note`, `created_at` *, `updated_at` *, `deleted_at`

**watchlist_loans**: Overdue loans to follow up (borrower name, amount, days overdue, next action).  
`id` *, `bank_id` *, `org_unit_id` *, `upload_id`, `borrower_name` *, `amount` *, `days_overdue`, `next_action`, `next_action_date`, `resolved_at`, `created_by` *, `created_at` *, `updated_at` *

### Communication

**broadcasts**: Messages sent to many people at once (app, SMS, Telegram).  
`id` *, `bank_id` *, `sender_id` *, `message` *, `channels` *, `target` *, `target_label` *, `recipient_count` *, `sms_count` *, `created_at` *

**broadcast_deliveries**: Each recipient of a broadcast and whether it was delivered.  
`id` *, `bank_id` *, `broadcast_id` *, `channel` *, `user_id`, `contact_id`, `channel_id`, `name`, `address`, `status` *, `error`, `provider_ref`, `updated_at` *

**channels**: Team chat channels, and Telegram groups linked to them.  
`id` *, `bank_id` *, `kind` *, `name` *, `org_unit_id`, `external_id`, `link_code`, `created_by`, `is_active` *, `created_at` *

**messages**: Messages in team channels (from the app or from linked Telegram groups).  
`id` *, `bank_id` *, `channel_id` *, `sender_user_id`, `sender_external`, `body`, `file_id`, `external_message_id`, `delivery`, `sent_at` *

**message_reads**: Who has read which channel up to which message.  
`channel_id` *, `user_id` *, `bank_id` *, `last_read_at` *

**mail_accounts**: A person's connected mailbox (IMAP/SMTP or Microsoft 365). Password or tokens encrypted.  
`id` *, `bank_id` *, `user_id` *, `provider` *, `email_address` *, `display_name`, `credentials_enc` *, `settings` *, `status` *, `last_error`, `last_sync_at`, `created_at` *

**mail_messages**: Headers of messages in connected mailboxes (the text stays on the mail server).  
`id` *, `bank_id` *, `account_id` *, `folder` *, `uid` *, `message_id`, `from_addr`, `from_name`, `to_addrs` *, `cc_addrs` *, `subject`, `received_at` *, `is_read` *, `has_attachments` *

**mail_drafts**: Email drafts, including ones an assistant wrote for a leader.  
`id` *, `bank_id` *, `account_id` *, `owner_id` *, `author_id` *, `to_addrs` *, `cc_addrs` *, `bcc_addrs` *, `subject` *, `body_text` *, `attachment_ids` *, `in_reply_to`, `status` *, `error`, `sent_at`, `created_at` *, `updated_at` *

**integrations**: Each bank's connections (SMS, Telegram, AI provider, Microsoft 365). Secrets are encrypted.  
`id` *, `bank_id` *, `kind` *, `provider` *, `config_enc` *, `public` *, `enabled` *, `status`, `updated_at` *

### Platform and pilot

**files**: Every uploaded or generated file (signatures, stamps, PDFs, photos): where it is stored, owner, privacy.  
`id` *, `bank_id`, `owner_id`, `is_private` *, `storage_key` *, `file_name` *, `mime_type` *, `size_bytes` *, `sha256` *, `created_at` *

**notifications**: In-app notifications under the bell (also sent as phone alerts).  
`id` *, `bank_id` *, `user_id` *, `event` *, `title` *, `body`, `link`, `read_at`, `created_at` *

**audit_log**: Who did what and when (sign-ins, changes, signatures). Staff records are not logged here.  
`id` *, `bank_id`, `user_id`, `action` *, `entity` *, `entity_id`, `before`, `after`, `ip`, `user_agent`, `created_at` *

**jobs**: Background work queue: SMS, Telegram, push and email sending, with retries.  
`id` *, `bank_id`, `kind` *, `payload` *, `status` *, `attempts` *, `max_attempts` *, `run_at` *, `locked_at`, `last_error`, `created_at` *, `done_at`

**onboarding_imports**: Excel imports of a bank's structure and people, with the welcome list.  
`id` *, `bank_id` *, `created_by` *, `file_name`, `status` *, `plan` *, `result`, `welcome_file_id`, `created_at` *, `imported_at`

**feedback**: Pilot feedback from users and the answer from the Bank Admin.  
`id` *, `bank_id` *, `user_id` *, `kind` *, `module_key`, `message` *, `app_info`, `status` *, `admin_note`, `created_at` *, `updated_at` *

**ai_requests**: One row per AI request: who, feature, provider, token counts. Never the text.  
`id` *, `bank_id` *, `user_id` *, `feature` *, `provider` *, `model`, `input_tokens`, `output_tokens`, `ok` *, `created_at` *

**idempotency_keys**: Changes sent from phones that were offline, so each is made only once (kept two days).  
`user_id` *, `key` *, `bank_id`, `method` *, `path` *, `status`, `body`, `created_at` *

**knex_migrations**: Which database migrations have run (managed by the app).  
`id` *, `name`, `batch`, `migration_time`

**knex_migrations_lock**: Stops two servers running migrations at the same time.  
`index` *, `is_locked`

## Common commands

| Task | On your PC | On the server (in /opt/blp) |
| --- | --- | --- |
| Apply migrations | `npm run db:migrate` | automatic when the app starts |
| Create the Super Admin | `npm run db:seed` | `docker compose exec api node dist/cli/seed.js` |
| Load the Demo Bank | `npm run db:demo` | `docker compose exec api node dist/cli/seed.js --demo` |
| Open a SQL prompt | `psql -U blp -d blp` (password `blp`) | `docker compose exec db psql -U postgres -d blp` |
| Back up | `pg_dump -U blp -d blp -Fc -f blp.dump` | `sh deploy/backup.sh` (daily at 02:00) |
| Restore | `pg_restore -U blp -d blp --clean --if-exists blp.dump` | `sh database/restore.sh backups/blp-DATE.dump backups/storage-DATE.tgz` |

## Adding a table or a column

1. Add a new migration file in `backend/src/db/migrations`, for example `0012_meetings.ts`, with `up` and `down` (copy the style of `0011_microsoft.ts`).
2. For a bank table: add `bank_id`, then `ENABLE` and `FORCE ROW LEVEL SECURITY` with the `tenant_isolation` policy using `app_bank_ok(bank_id)`.
3. Register it in `backend/src/db/migrate.ts`.
4. Run `npm run db:migrate`, add a test in `backend/tests`, and update `schema.sql` (`pg_dump --schema-only --no-owner --no-privileges -U blp -d blp > database/schema.sql`).
