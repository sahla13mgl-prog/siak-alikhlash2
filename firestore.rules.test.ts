import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');

test('firestore.rules enforces default-deny catch-all and email verification', () => {
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
  assert.match(rules, /request\.auth != null && request\.auth\.token\.email_verified == true/);
  assert.match(rules, /m\.taqiyyuddin17@admin\.sd\.belajar\.id/);
});

test('firestore.rules enforces Dirty Dozen protections', () => {
  // 1 & 2: User self-registration locked to siswa + verified email
  assert.match(rules, /incoming\(\)\.role == 'siswa'/);
  // 3 & 4: Student isolation on students, invoices, income_transactions
  assert.match(rules, /isSiswa\(\) && resource\.data\.accountUid == request\.auth\.uid/);
  assert.match(rules, /isSiswa\(\) && resource\.data\.studentUid == request\.auth\.uid/);
  // 5: Komite is strictly read-only (no allow create/update/delete mentions isKomite)
  assert.doesNotMatch(rules, /allow (create|update|delete|write):[^\n]*isKomite/);
  // 6: Validation helpers enforce hasAll + hasOnly
  assert.match(rules, /data\.keys\(\)\.hasAll/);
  assert.match(rules, /data\.keys\(\)\.hasOnly/);
  // 7 & 8: Audit logs are strictly immutable
  assert.match(rules, /match \/audit_logs\/\{logId\}[\s\S]*allow update, delete: if false;/);
  // 9: ID poisoning guard
  assert.match(rules, /function isValidId\(id\)/);
  // 10: Officer UID enforcement
  assert.match(rules, /incoming\(\)\.officerUid == request\.auth\.uid/);
  // 11: Server timestamp enforcement
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  // 12: Positive integer money validation
  assert.match(rules, /data\.paidAmount is int && data\.paidAmount > 0/);
});
