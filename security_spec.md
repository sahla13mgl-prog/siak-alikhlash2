# SIAK AL IKHLASH — Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default-Deny Catch-All**: Every unmatched path under `/databases/{database}/documents` is rejected.
2. **Verified Identity & Anti-Spoofing**: All reads and writes require `request.auth != null && request.auth.token.email_verified == true`. Role resolution checks `/admins/{uid}` or `/users/{uid}` or bootstrapped primary admin email (`m.taqiyyuddin17@admin.sd.belajar.id` with `email_verified == true`), never trusting client-supplied role claims alone.
3. **Student Isolation**: A `siswa` user can only `get` or `list` their own student record (`resource.data.accountUid == request.auth.uid`), their own invoices (`resource.data.studentUid == request.auth.uid`), their own income receipts (`resource.data.studentUid == request.auth.uid`), and their own notifications (`resource.data.targetUid == request.auth.uid`). They can never read or list other students' PII or financial records.
4. **Komite Strict Read-Only**: A `komite` user can read financial reports/aggregates (`school_profile`, `invoices`, `income_transactions`, `expense_transactions`, `cash_adjustments`) without student PII exposure or any write/create/update/delete capability.
5. **Immutable Audit Logs**: `audit_logs` are append-only (`create` allowed for verified staff matching `actorUid == request.auth.uid`, `createdAt == request.time`). `update` and `delete` are strictly forbidden for Bendahara, Komite, and Siswa (and only Administrator can manage system records if legally required, though reversals are preferred).
6. **Temporal Integrity & Path Hardening**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), every string has explicit `.size()` bounds, and timestamps use `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Assigned Admin Role Escalation**: Unprivileged user creates `/users/{uid}` with `role: "administrator"` -> **MUST FAIL (`PERMISSION_DENIED`)**.
2. **Unverified Email Spoofing**: Request with `email: "m.taqiyyuddin17@admin.sd.belajar.id"` and `email_verified: false` -> **MUST FAIL (`PERMISSION_DENIED`)**.
3. **Cross-Student Invoice Snooping**: `siswa` A requests `get /invoices/inv_student_b` where `studentUid != request.auth.uid` -> **MUST FAIL (`PERMISSION_DENIED`)**.
4. **Blanket Student List Scraping**: `siswa` runs `list /students` without matching `accountUid == request.auth.uid` -> **MUST FAIL (`PERMISSION_DENIED`)**.
5. **Komite Transaction Tampering**: `komite` attempts `create /income_transactions/{id}` or `update /expense_transactions/{id}` -> **MUST FAIL (`PERMISSION_DENIED`)**.
6. **Shadow Ghost Field Injection**: `bendahara` updates an invoice with extra undeclared field `isVerifiedByBypass: true` -> **MUST FAIL (`PERMISSION_DENIED`)**.
7. **Audit Log Deletion by Bendahara**: `bendahara` attempts `delete /audit_logs/{logId}` -> **MUST FAIL (`PERMISSION_DENIED`)**.
8. **Audit Log Tampering**: `bendahara` attempts `update /audit_logs/{logId}` -> **MUST FAIL (`PERMISSION_DENIED`)**.
9. **Resource Poisoning via Oversized ID**: Attempt `create /students/{1500_char_id}` -> **MUST FAIL (`PERMISSION_DENIED`)**.
10. **Officer UID Spoofing**: `bendahara` creates `/income_transactions/{id}` with `officerUid: "other_uid"` -> **MUST FAIL (`PERMISSION_DENIED`)**.
11. **Backdated Server Timestamp Forgery**: Creating a transaction with arbitrary `createdAt` not equal to `request.time` -> **MUST FAIL (`PERMISSION_DENIED`)**.
12. **Negative Payment / Value Poisoning**: Creating `/income_transactions/{id}` with `paidAmount: -50000` or string `"50000"` -> **MUST FAIL (`PERMISSION_DENIED`)**.
