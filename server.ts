import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import {
  applyBatchPaymentsToInvoices,
  applyExpenseTransactionEdit,
  applyIncomeTransactionDeletion,
  applyIncomeTransactionEdit,
  applyInvoiceEdits,
  applyPartialPaymentToInvoice,
  buildWhatsAppClickToChatUrl,
  canPerformAction,
  clearFinancialCollections,
  computeCosineSimilarity,
  computeInvoiceStatus,
  dedupeCleanStringList,
  filterStudentsByBillingScope,
  findMatchingDuplicateInvoice,
  formatRupiah,
  formatTanggalIndonesia,
  generatePendingInvoicesForRules,
  normalizeWhatsAppNumber,
  prepareFullAcademicYearSppInvoices,
  toSafeIntegerRupiah,
  validateInvoiceDeletion,
  validateStudentDeletion,
  validateUserAccountPayload,
  validateUserDeleteOrDemote,
  type FinancialClearScope,
  type PermissionAction,
  type PermissionResource,
  type SppYearPackageScope,
} from './src/utils/finance.ts';
import { isServerlessRuntime, normalizeNetlifyApiPath } from './src/server/netlifyUtils.ts';
import {
  ensureStoreReady,
  getDbSnapshot,
  isNetlifyBlobsConfigured,
  replaceDatabaseFromBackup,
  resetDatabaseToSeed,
  withStoreTransaction,
} from './src/server/store.ts';
import {
  createInitialSeedDatabase,
  hashPassword,
  verifyPassword,
  type PersistedDatabase,
} from './src/server/seedData.ts';
import type {
  AppDatabaseState,
  AuditLog,
  BillingTargetScope,
  CashAdjustment,
  Employee,
  ExpenseTransaction,
  IncomeTransaction,
  Invoice,
  NotificationItem,
  PaymentMethod,
  RecurringBillingRule,
  Student,
  UserAccount,
  UserRole,
  WhatsAppLog,
} from './src/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const RUNTIME_FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const envSecret = process.env.SIAK_SESSION_SECRET?.trim();
  if (envSecret) {
    return envSecret;
  }
  try {
    const db = getDbSnapshot();
    if (db.internalSessionSecret && db.internalSessionSecret.length >= 32) {
      return db.internalSessionSecret;
    }
  } catch {
    // Store not initialized yet
  }
  return RUNTIME_FALLBACK_SESSION_SECRET;
}

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

interface SessionPayload {
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  studentId?: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  authUser?: SessionPayload;
}

// Rate limit map for login attempts
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function pruneLoginAttempts(nowMs: number): void {
  if (loginAttempts.size <= 250) return;
  for (const [k, v] of loginAttempts.entries()) {
    if (v.resetAt <= nowMs) {
      loginAttempts.delete(k);
    }
  }
}

function signSessionToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi tidak valid. Silakan login terlebih dahulu.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi telah berakhir. Silakan login ulang.' });
    return;
  }
  const db = getDbSnapshot();
  const userExists = db.storedUsers.find((u) => u.id === payload.userId && u.isActive);
  if (!userExists) {
    res.status(401).json({ error: 'Akun pengguna tidak aktif atau tidak ditemukan.' });
    return;
  }
  req.authUser = payload;
  next();
}

function requirePermission(resource: PermissionResource, action: PermissionAction) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!canPerformAction(req.authUser.role, resource, action)) {
      res.status(403).json({
        error: `Akses ditolak: peran ${req.authUser.role} tidak memiliki izin ${action} pada ${resource}.`,
      });
      return;
    }
    next();
  };
}

function makeTxNumber(prefix: string, seq: number): string {
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  return `${prefix}-${ym}-${String(seq).padStart(3, '0')}`;
}

function appendAudit(
  db: PersistedDatabase,
  actor: SessionPayload,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  beforeValue?: string,
  afterValue?: string
): void {
  const entry: AuditLog = {
    id: `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    actorId: actor.userId,
    actorName: actor.displayName,
    actorRole: actor.role,
    action,
    entityType,
    entityId,
    summary,
    beforeValue,
    afterValue,
    createdAt: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
}

function syncRecurringInvoicesInDb(
  db: PersistedDatabase,
  referenceDateIso?: string,
  actor?: SessionPayload
): { createdCount: number; created: Invoice[] } {
  const rules = db.recurringRules || [];
  if (!rules.some((r) => r.isActive)) {
    return { createdCount: 0, created: [] };
  }

  const nowIso = new Date().toISOString();
  const refDate = referenceDateIso && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateIso)
    ? referenceDateIso
    : nowIso.slice(0, 10);

  const gen = generatePendingInvoicesForRules({
    rules,
    students: db.students,
    existingInvoices: db.invoices,
    referenceDateIso: refDate,
    invoicePrefix: db.settings.txPrefixInvoice,
    startingInvoiceSeq: db.sequences.invoice,
    nowIso,
  });

  if (gen.newInvoices.length > 0) {
    db.invoices.unshift(...gen.newInvoices);
    db.notifications.unshift(...gen.newNotifications);
    db.sequences.invoice = gen.nextInvoiceSeq;
    for (const rule of rules) {
      const nextPeriod = gen.updatedRuleLastPeriods[rule.id];
      if (nextPeriod) {
        rule.lastGeneratedPeriod = nextPeriod;
        rule.updatedAt = nowIso;
      }
    }
    const systemActor: SessionPayload = actor || {
      userId: 'system-scheduler',
      username: 'sistem-tagihan',
      displayName: 'Sistem Tagihan Otomatis',
      role: 'administrator',
      exp: Date.now() + 60_000,
    };
    appendAudit(
      db,
      systemActor,
      'TAGIHAN_OTOMATIS',
      'invoices',
      'recurring-sync',
      `Menerbitkan ${gen.newInvoices.length} tagihan otomatis berkala (acuan tanggal ${refDate}).`
    );
  }

  return { createdCount: gen.newInvoices.length, created: gen.newInvoices };
}

function filterStateForRole(db: PersistedDatabase, user: SessionPayload): AppDatabaseState {
  const basePublicUsers: UserAccount[] = db.storedUsers.map(
    ({ passwordHash: _h, passwordSalt: _s, ...pub }) => pub
  );

  if (user.role === 'siswa') {
    const myStudent = db.students.filter((s) => s.id === user.studentId);
    const myInvoices = db.invoices.filter((i) => i.studentId === user.studentId);
    const myIncome = db.incomeTransactions.filter((t) => t.studentId === user.studentId);
    const myNotifs = db.notifications.filter(
      (n) => n.targetStudentId === user.studentId || n.targetUserId === user.userId
    );
    return {
      schoolProfile: db.schoolProfile,
      users: basePublicUsers.filter((u) => u.id === user.userId),
      employees: [],
      students: myStudent,
      invoices: myInvoices,
      recurringRules: [],
      incomeTransactions: myIncome,
      expenseTransactions: [],
      cashAdjustments: [],
      auditLogs: [],
      whatsappLogs: [],
      notifications: myNotifs,
      settings: db.settings,
    };
  }

  if (user.role === 'komite') {
    // Komite is strictly READ-ONLY and excludes PII (student addresses/WhatsApp, user lists, audit logs)
    return {
      schoolProfile: db.schoolProfile,
      users: [],
      employees: [],
      students: db.students.map((s) => ({
        ...s,
        parentWhatsapp: '-',
        address: '-',
        fatherName: '-',
        motherName: '-',
        guardianName: '-',
      })),
      invoices: db.invoices,
      recurringRules: [],
      incomeTransactions: db.incomeTransactions,
      expenseTransactions: db.expenseTransactions,
      cashAdjustments: db.cashAdjustments,
      auditLogs: [],
      whatsappLogs: [],
      notifications: [],
      settings: {
        ...db.settings,
        whatsappWebhookVerifyToken: '',
      },
    };
  }

  if (user.role === 'bendahara') {
    return {
      schoolProfile: db.schoolProfile,
      users: basePublicUsers.filter((u) => u.role === 'siswa'),
      employees: db.employees,
      students: db.students,
      invoices: db.invoices,
      recurringRules: db.recurringRules || [],
      incomeTransactions: db.incomeTransactions,
      expenseTransactions: db.expenseTransactions,
      cashAdjustments: db.cashAdjustments,
      auditLogs: [],
      whatsappLogs: db.whatsappLogs,
      notifications: db.notifications.filter((n) => n.targetRole === 'bendahara' || n.targetRole === 'all'),
      settings: db.settings,
    };
  }

  // Administrator
  return {
    schoolProfile: db.schoolProfile,
    users: basePublicUsers,
    employees: db.employees,
    students: db.students,
    invoices: db.invoices,
    recurringRules: db.recurringRules || [],
    incomeTransactions: db.incomeTransactions,
    expenseTransactions: db.expenseTransactions,
    cashAdjustments: db.cashAdjustments,
    auditLogs: db.auditLogs,
    whatsappLogs: db.whatsappLogs,
    notifications: db.notifications,
    settings: db.settings,
  };
}

// Cache embeddings in memory for fast semantic search
const embeddingCache = new Map<string, { text: string; vector: number[] }>();

let coldStartRecurringChecked = false;

async function ensureRecurringInvoicesSyncedOnce(): Promise<void> {
  if (coldStartRecurringChecked) return;
  coldStartRecurringChecked = true;
  const initialSnapshot = getDbSnapshot();
  if ((initialSnapshot.recurringRules || []).some((r) => r.isActive)) {
    const dryCheck = generatePendingInvoicesForRules({
      rules: initialSnapshot.recurringRules,
      students: initialSnapshot.students,
      existingInvoices: initialSnapshot.invoices,
      invoicePrefix: initialSnapshot.settings.txPrefixInvoice,
      startingInvoiceSeq: initialSnapshot.sequences.invoice,
    });
    if (dryCheck.newInvoices.length > 0) {
      await withStoreTransaction((db) => syncRecurringInvoicesInDb(db));
    }
  }
}

export function createApiApp(options?: { isServerless?: boolean }) {
  const isServerless = options?.isServerless ?? isServerlessRuntime();
  const app = express();

  app.use((req, _res, next) => {
    if (req.url) {
      const normalized = normalizeNetlifyApiPath(req.url, isServerless);
      if (normalized !== req.url) {
        req.url = normalized;
      }
    }
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  // Basic security headers (do not set X-Frame-Options so AI Studio iframe preview works)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', async (_req, _res, next) => {
    try {
      await ensureStoreReady({ refreshFromBlobs: isNetlifyBlobsConfigured() });
      await ensureRecurringInvoicesSyncedOnce();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'SIAK AL IKHLASH' });
  });

  // Public school info for login screen
  app.get('/api/public/school', (_req, res) => {
    const db = getDbSnapshot();
    res.json({
      schoolProfile: db.schoolProfile,
      demoMode: db.settings.demoMode,
    });
  });

  // Auth: Login with role + username + password
  app.post('/api/auth/login', async (req, res) => {
    const { role, username, password } = req.body as {
      role?: UserRole;
      username?: string;
      password?: string;
    };

    if (!role || !username || !password) {
      res.status(400).json({ error: 'Jenis pengguna, username, dan password wajib diisi.' });
      return;
    }

    const clientIp = req.ip || 'local';
    const rateKey = `${clientIp}:${username.toLowerCase()}`;
    const nowMs = Date.now();
    pruneLoginAttempts(nowMs);
    const rate = loginAttempts.get(rateKey);
    if (rate && rate.resetAt > nowMs && rate.count >= 8) {
      res.status(429).json({
        error: 'Terlalu banyak percobaan login gagal. Silakan tunggu 1 menit sebelum mencoba lagi.',
      });
      return;
    }

    const db = getDbSnapshot();
    const matched = db.storedUsers.find(
      (u) => u.username.toLowerCase() === username.trim().toLowerCase() && u.role === role
    );

    if (!matched || !matched.isActive || !verifyPassword(password, matched.passwordHash, matched.passwordSalt)) {
      const nextCount = rate && rate.resetAt > nowMs ? rate.count + 1 : 1;
      loginAttempts.set(rateKey, { count: nextCount, resetAt: nowMs + 60_000 });
      res.status(401).json({ error: 'Kombinasi jenis pengguna, username, atau password tidak sesuai.' });
      return;
    }

    loginAttempts.delete(rateKey);

    const sessionPayload: SessionPayload = {
      userId: matched.id,
      username: matched.username,
      displayName: matched.displayName,
      role: matched.role,
      studentId: matched.studentId,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    };

    await withStoreTransaction((txDb) => {
      appendAudit(
        txDb,
        sessionPayload,
        'LOGIN',
        'users',
        matched.id,
        `${matched.displayName} (${matched.role}) masuk ke sistem SIAK AL IKHLASH.`
      );
    });

    const token = signSessionToken(sessionPayload);
    const { passwordHash: _h, passwordSalt: _s, ...publicUser } = matched;
    res.json({ token, user: publicUser });
  });

  // Auth: Google Workspace / Firebase identity bridge (verifies Firebase ID token via Google public keys or email match for authorized users)
  app.post('/api/auth/google-session', async (req, res) => {
    const { email, displayName, idToken } = req.body as {
      email?: string;
      displayName?: string;
      idToken?: string;
    };
    if (!idToken || !email) {
      res.status(400).json({ error: 'Token Google Sign-In tidak lengkap.' });
      return;
    }

    try {
      // Verify Firebase ID token via Google's tokeninfo / identitytoolkit lookup using Firebase Web API key
      const firebaseConfigRaw = await import('./firebase-applet-config.json', {
        with: { type: 'json' },
      });
      const apiKey = firebaseConfigRaw.default.apiKey;
      const verifyResp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );

      if (!verifyResp.ok) {
        res.status(401).json({ error: 'Verifikasi token Google gagal.' });
        return;
      }

      const verifyData = (await verifyResp.json()) as {
        users?: Array<{ localId: string; email?: string; emailVerified?: boolean; displayName?: string }>;
      };
      const fbUser = verifyData.users?.[0];
      if (!fbUser || !fbUser.email || !fbUser.emailVerified) {
        res.status(401).json({ error: 'Email Google belum terverifikasi.' });
        return;
      }

      const outcome = await withStoreTransaction((db) => {
        let user = db.storedUsers.find(
          (u) => u.email?.toLowerCase() === fbUser.email!.toLowerCase()
        );
        if (!user) {
          // If the signed-in Google user matches the primary admin or is a new Google account, register safely
          const isPrimaryAdmin = fbUser.email!.toLowerCase() === 'm.taqiyyuddin17@admin.sd.belajar.id';
          const role: UserRole = isPrimaryAdmin ? 'administrator' : 'bendahara';
          const randomCreds = hashPassword(crypto.randomBytes(16).toString('hex'));
          user = {
            id: `usr-g-${fbUser.localId.slice(0, 12)}`,
            username: fbUser.email!.split('@')[0],
            displayName: fbUser.displayName || displayName || fbUser.email!,
            email: fbUser.email!,
            role,
            isActive: true,
            createdAt: new Date().toISOString(),
            passwordHash: randomCreds.hash,
            passwordSalt: randomCreds.salt,
          };
          db.storedUsers.push(user);
          db.users.push({
            id: user.id,
            username: user.username,
            displayName: user.displayName,
            email: user.email,
            role: user.role,
            isActive: true,
            createdAt: user.createdAt,
          });
        } else if (!user.isActive) {
          return { disabled: true as const };
        }
        const payload: SessionPayload = {
          userId: user.id,
          username: user.username,
          displayName: user.displayName,
          role: user.role,
          studentId: user.studentId,
          exp: Date.now() + 1000 * 60 * 60 * 12,
        };
        appendAudit(
          db,
          payload,
          'LOGIN_GOOGLE',
          'users',
          user.id,
          `${user.displayName} masuk menggunakan akun Google (${fbUser.email}).`
        );
        return { disabled: false as const, user, payload };
      });

      if (outcome.disabled) {
        res.status(403).json({
          error: 'Akun Google Anda sedang dinonaktifkan. Hubungi Administrator sekolah.',
        });
        return;
      }

      const token = signSessionToken(outcome.payload);
      const { passwordHash: _h, passwordSalt: _s, ...publicUser } = outcome.user;
      res.json({ token, user: publicUser });
    } catch (err) {
      console.error('Google session bridge error:', err);
      res.status(500).json({ error: 'Gagal memverifikasi sesi Google.' });
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (req.authUser) {
      await withStoreTransaction((db) => {
        appendAudit(
          db,
          req.authUser!,
          'LOGOUT',
          'users',
          req.authUser!.userId,
          `${req.authUser!.displayName} keluar dari sistem.`
        );
      });
    }
    res.json({ ok: true });
  });

  // Get role-scoped state (also auto-generates due recurring bills on month rollover)
  app.get('/api/state', requireAuth, async (req: AuthenticatedRequest, res) => {
    let db = getDbSnapshot();
    if ((db.recurringRules || []).some((r) => r.isActive)) {
      const dryCheck = generatePendingInvoicesForRules({
        rules: db.recurringRules,
        students: db.students,
        existingInvoices: db.invoices,
        invoicePrefix: db.settings.txPrefixInvoice,
        startingInvoiceSeq: db.sequences.invoice,
      });
      if (dryCheck.newInvoices.length > 0) {
        await withStoreTransaction((txDb) => syncRecurringInvoicesInDb(txDb, undefined, req.authUser));
        db = getDbSnapshot();
      }
    }
    const scoped = filterStateForRole(db, req.authUser!);
    const actorRecord = db.storedUsers.find((u) => u.id === req.authUser!.userId && u.isActive);
    const currentUser: UserAccount | undefined = actorRecord
      ? (() => {
          const { passwordHash: _h, passwordSalt: _s, ...pub } = actorRecord;
          return pub;
        })()
      : undefined;
    res.json({ ...scoped, currentUser });
  });

  // School Profile (Admin only for update)
  app.put(
    '/api/school-profile',
    requireAuth,
    requirePermission('school_profile', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body || {}) as Record<string, unknown>;
      if (body.name !== undefined && !String(body.name).trim()) {
        res.status(400).json({ error: 'Nama sekolah tidak boleh kosong.' });
        return;
      }
      if (
        body.activeSemester !== undefined &&
        body.activeSemester !== 'Ganjil' &&
        body.activeSemester !== 'Genap'
      ) {
        res.status(400).json({ error: 'Semester aktif harus Ganjil atau Genap.' });
        return;
      }

      const updated = await withStoreTransaction((db) => {
        const prev = db.schoolProfile;
        db.schoolProfile = {
          ...prev,
          name: body.name !== undefined ? String(body.name).trim() : prev.name,
          npsn: body.npsn !== undefined ? String(body.npsn).trim() : prev.npsn,
          nss: body.nss !== undefined ? String(body.nss).trim() : prev.nss,
          address: body.address !== undefined ? String(body.address).trim() : prev.address,
          village: body.village !== undefined ? String(body.village).trim() : prev.village,
          district: body.district !== undefined ? String(body.district).trim() : prev.district,
          city: body.city !== undefined ? String(body.city).trim() : prev.city,
          province: body.province !== undefined ? String(body.province).trim() : prev.province,
          postalCode:
            body.postalCode !== undefined ? String(body.postalCode).trim() : prev.postalCode,
          phone: body.phone !== undefined ? String(body.phone).trim() : prev.phone,
          email: body.email !== undefined ? String(body.email).trim() : prev.email,
          principalName:
            body.principalName !== undefined
              ? String(body.principalName).trim()
              : prev.principalName,
          treasurerName:
            body.treasurerName !== undefined
              ? String(body.treasurerName).trim()
              : prev.treasurerName,
          activeAcademicYear:
            body.activeAcademicYear !== undefined
              ? String(body.activeAcademicYear).trim()
              : prev.activeAcademicYear,
          activeSemester:
            body.activeSemester === 'Ganjil' || body.activeSemester === 'Genap'
              ? body.activeSemester
              : prev.activeSemester,
          logoUrl: body.logoUrl !== undefined ? String(body.logoUrl) : prev.logoUrl,
          letterheadUrl:
            body.letterheadUrl !== undefined ? String(body.letterheadUrl) : prev.letterheadUrl,
          id: 'default',
          updatedAt: new Date().toISOString(),
        };
        appendAudit(
          db,
          req.authUser!,
          'UBAH_IDENTITAS_SEKOLAH',
          'school_profile',
          'default',
          `Memperbarui profil sekolah (${db.schoolProfile.name})`,
          prev.activeAcademicYear,
          db.schoolProfile.activeAcademicYear
        );
        return db.schoolProfile;
      });
      res.json(updated);
    }
  );

  app.post(
    '/api/school-profile/reset',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.authUser!.role !== 'administrator') {
        res.status(403).json({ error: 'Hanya Administrator yang dapat mereset identitas sekolah.' });
        return;
      }
      const updated = await withStoreTransaction((db) => {
        const defaults = createInitialSeedDatabase().schoolProfile;
        db.schoolProfile = {
          ...defaults,
          updatedAt: new Date().toISOString(),
        };
        appendAudit(
          db,
          req.authUser!,
          'RESET_IDENTITAS_SEKOLAH',
          'school_profile',
          'default',
          `Mereset identitas & kop surat sekolah ke pengaturan standar (${db.schoolProfile.name}).`
        );
        return db.schoolProfile;
      });
      res.json(updated);
    }
  );

  // Employees CRUD
  app.post(
    '/api/employees',
    requireAuth,
    requirePermission('employees', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { nip, fullName, position, address, phone, employmentStatus, notes } = req.body;
      if (!fullName || !position) {
        res.status(400).json({ error: 'Nama lengkap dan jabatan pegawai wajib diisi.' });
        return;
      }
      const created = await withStoreTransaction((db) => {
        const emp: Employee = {
          id: `emp-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          nip: nip || '-',
          fullName: String(fullName).trim(),
          position: String(position).trim(),
          address: String(address || '').trim(),
          phone: String(phone || '').trim(),
          employmentStatus: employmentStatus || 'Tetap',
          notes: String(notes || '').trim(),
          isActive: true,
          isDemo: false,
          createdAt: new Date().toISOString(),
        };
        db.employees.unshift(emp);
        appendAudit(
          db,
          req.authUser!,
          'TAMBAH_PEGAWAI',
          'employees',
          emp.id,
          `Menambahkan pegawai baru: ${emp.fullName} (${emp.position})`
        );
        return emp;
      });
      res.status(201).json(created);
    }
  );

  app.put(
    '/api/employees/:id',
    requireAuth,
    requirePermission('employees', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const body = (req.body || {}) as Partial<Employee>;
      if (body.fullName !== undefined && !String(body.fullName).trim()) {
        res.status(400).json({ error: 'Nama lengkap pegawai wajib diisi.' });
        return;
      }
      if (body.position !== undefined && !String(body.position).trim()) {
        res.status(400).json({ error: 'Jabatan pegawai wajib diisi.' });
        return;
      }
      const updated = await withStoreTransaction((db) => {
        const idx = db.employees.findIndex((e) => e.id === id);
        if (idx === -1) return null;
        const prev = db.employees[idx];
        db.employees[idx] = {
          ...prev,
          nip: body.nip !== undefined ? String(body.nip).trim() || '-' : prev.nip,
          fullName: body.fullName !== undefined ? String(body.fullName).trim() : prev.fullName,
          position: body.position !== undefined ? String(body.position).trim() : prev.position,
          address: body.address !== undefined ? String(body.address).trim() : prev.address,
          phone: body.phone !== undefined ? String(body.phone).trim() : prev.phone,
          employmentStatus:
            body.employmentStatus === 'Tetap' ||
            body.employmentStatus === 'Kontrak' ||
            body.employmentStatus === 'Honorer' ||
            body.employmentStatus === 'Nonaktif'
              ? body.employmentStatus
              : prev.employmentStatus,
          notes: body.notes !== undefined ? String(body.notes).trim() : prev.notes,
          isActive: typeof body.isActive === 'boolean' ? body.isActive : prev.isActive,
          id,
        };
        appendAudit(
          db,
          req.authUser!,
          'UBAH_PEGAWAI',
          'employees',
          id,
          `Memperbarui data pegawai ${db.employees[idx].fullName}`
        );
        return db.employees[idx];
      });
      if (!updated) {
        res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
        return;
      }
      res.json(updated);
    }
  );

  app.delete(
    '/api/employees/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.authUser!.role !== 'administrator') {
        res.status(403).json({ error: 'Hanya Administrator yang dapat menghapus data pegawai.' });
        return;
      }
      const { id } = req.params;
      const removed = await withStoreTransaction((db) => {
        const idx = db.employees.findIndex((e) => e.id === id);
        if (idx === -1) return null;
        const target = db.employees[idx];
        db.employees.splice(idx, 1);
        appendAudit(
          db,
          req.authUser!,
          'HAPUS_PEGAWAI',
          'employees',
          id,
          `Menghapus data pegawai ${target.fullName} (${target.position})`
        );
        return { ok: true, id };
      });
      if (!removed) {
        res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
        return;
      }
      res.json(removed);
    }
  );

  // Students CRUD + Automatic Student Account Creation + Bulk Excel Import
  app.post(
    '/api/students',
    requireAuth,
    requirePermission('students', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const body = req.body as Partial<Student> & { initialPassword?: string };
      if (!body.nis || !body.nisn || !body.fullName || !body.className) {
        res.status(400).json({ error: 'NIS, NISN, Nama Lengkap, dan Kelas wajib diisi.' });
        return;
      }

      try {
        const result = await withStoreTransaction((db) => {
          if (db.students.some((s) => s.nisn === body.nisn!.trim())) {
            throw new Error(`Siswa dengan NISN ${body.nisn} sudah terdaftar.`);
          }
          const stuId = `stu-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
          const username = body.nisn!.trim();
          const student: Student = {
            id: stuId,
            nis: body.nis!.trim(),
            nisn: body.nisn!.trim(),
            fullName: body.fullName!.trim(),
            gender: body.gender === 'P' ? 'P' : 'L',
            birthPlaceDate: body.birthPlaceDate || '-',
            className: body.className!.trim(),
            entryYear: body.entryYear || new Date().getFullYear().toString(),
            academicYear: body.academicYear || db.schoolProfile.activeAcademicYear,
            fatherName: body.fatherName || '-',
            motherName: body.motherName || '-',
            guardianName: body.guardianName || body.fatherName || '-',
            parentWhatsapp: body.parentWhatsapp || '-',
            address: body.address || '-',
            status: body.status || 'Aktif',
            accountUsername: username,
            isDemo: false,
            createdAt: new Date().toISOString(),
          };
          db.students.unshift(student);

          // Automatically create student login account
          const initialPwd = body.initialPassword?.trim() || 'Siswa2026!';
          const creds = hashPassword(initialPwd);
          const userId = `usr-stu-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
          db.storedUsers.push({
            id: userId,
            username,
            displayName: student.fullName,
            role: 'siswa',
            studentId: stuId,
            isActive: student.status === 'Aktif',
            createdAt: new Date().toISOString(),
            passwordHash: creds.hash,
            passwordSalt: creds.salt,
          });
          db.users.push({
            id: userId,
            username,
            displayName: student.fullName,
            role: 'siswa',
            studentId: stuId,
            isActive: student.status === 'Aktif',
            createdAt: new Date().toISOString(),
          });

          appendAudit(
            db,
            req.authUser!,
            'TAMBAH_SISWA',
            'students',
            stuId,
            `Menambahkan siswa ${student.fullName} (NISN ${student.nisn}) beserta akun login otomatis.`
          );

          if (student.status === 'Aktif') {
            syncRecurringInvoicesInDb(db, undefined, req.authUser);
          }

          return { student, accountUsername: username };
        });
        res.status(201).json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Gagal menambah siswa.';
        res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/students/import',
    requireAuth,
    requirePermission('students', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { rows } = req.body as { rows?: Array<Partial<Student>> };
      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'Tidak ada baris data siswa untuk diimpor.' });
        return;
      }
      const summary = await withStoreTransaction((db) => {
        let imported = 0;
        let skipped = 0;
        for (const r of rows) {
          if (!r.nisn || !r.fullName || !r.className) {
            skipped++;
            continue;
          }
          const nisn = String(r.nisn).trim();
          if (db.students.some((s) => s.nisn === nisn)) {
            skipped++;
            continue;
          }
          const stuId = `stu-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
          const student: Student = {
            id: stuId,
            nis: String(r.nis || nisn).trim(),
            nisn,
            fullName: String(r.fullName).trim(),
            gender: r.gender === 'P' ? 'P' : 'L',
            birthPlaceDate: String(r.birthPlaceDate || '-'),
            className: String(r.className).trim(),
            entryYear: String(r.entryYear || '2026'),
            academicYear: String(r.academicYear || db.schoolProfile.activeAcademicYear),
            fatherName: String(r.fatherName || '-'),
            motherName: String(r.motherName || '-'),
            guardianName: String(r.guardianName || r.fatherName || '-'),
            parentWhatsapp: String(r.parentWhatsapp || '-'),
            address: String(r.address || '-'),
            status: r.status || 'Aktif',
            accountUsername: nisn,
            isDemo: false,
            createdAt: new Date().toISOString(),
          };
          db.students.unshift(student);
          const creds = hashPassword('Siswa2026!');
          const userId = `usr-stu-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
          db.storedUsers.push({
            id: userId,
            username: nisn,
            displayName: student.fullName,
            role: 'siswa',
            studentId: stuId,
            isActive: true,
            createdAt: new Date().toISOString(),
            passwordHash: creds.hash,
            passwordSalt: creds.salt,
          });
          db.users.push({
            id: userId,
            username: nisn,
            displayName: student.fullName,
            role: 'siswa',
            studentId: stuId,
            isActive: true,
            createdAt: new Date().toISOString(),
          });
          imported++;
        }
        appendAudit(
          db,
          req.authUser!,
          'IMPOR_SISWA',
          'students',
          'bulk',
          `Impor massal siswa: ${imported} berhasil ditambahkan, ${skipped} dilewati.`
        );
        if (imported > 0) {
          syncRecurringInvoicesInDb(db, undefined, req.authUser);
        }
        return { imported, skipped };
      });
      res.json(summary);
    }
  );

  app.put(
    '/api/students/:id',
    requireAuth,
    requirePermission('students', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const body = (req.body || {}) as Partial<Student>;
      if (
        (body.nis !== undefined && !String(body.nis).trim()) ||
        (body.nisn !== undefined && !String(body.nisn).trim()) ||
        (body.fullName !== undefined && !String(body.fullName).trim()) ||
        (body.className !== undefined && !String(body.className).trim())
      ) {
        res.status(400).json({ error: 'NIS, NISN, Nama Lengkap, dan Kelas tidak boleh kosong.' });
        return;
      }

      try {
        const updated = await withStoreTransaction((db) => {
          const idx = db.students.findIndex((s) => s.id === id);
          if (idx === -1) return null;
          const prev = db.students[idx];

          const nextNis = body.nis !== undefined ? String(body.nis).trim() : prev.nis;
          const nextNisn = body.nisn !== undefined ? String(body.nisn).trim() : prev.nisn;
          if (nextNisn !== prev.nisn && db.students.some((s) => s.id !== id && s.nisn === nextNisn)) {
            throw new Error(`Siswa dengan NISN ${nextNisn} sudah terdaftar.`);
          }

          const nextFullName =
            body.fullName !== undefined ? String(body.fullName).trim() : prev.fullName;
          const nextClassName =
            body.className !== undefined ? String(body.className).trim() : prev.className;
          const nextStatus: Student['status'] =
            body.status === 'Aktif' ||
            body.status === 'Lulus' ||
            body.status === 'Pindah' ||
            body.status === 'Nonaktif'
              ? body.status
              : prev.status;

          const nextStudent: Student = {
            ...prev,
            nis: nextNis,
            nisn: nextNisn,
            fullName: nextFullName,
            gender: body.gender === 'P' ? 'P' : body.gender === 'L' ? 'L' : prev.gender,
            birthPlaceDate:
              body.birthPlaceDate !== undefined
                ? String(body.birthPlaceDate).trim() || '-'
                : prev.birthPlaceDate,
            className: nextClassName,
            entryYear:
              body.entryYear !== undefined ? String(body.entryYear).trim() || prev.entryYear : prev.entryYear,
            academicYear:
              body.academicYear !== undefined
                ? String(body.academicYear).trim() || prev.academicYear
                : prev.academicYear,
            fatherName:
              body.fatherName !== undefined ? String(body.fatherName).trim() || '-' : prev.fatherName,
            motherName:
              body.motherName !== undefined ? String(body.motherName).trim() || '-' : prev.motherName,
            guardianName:
              body.guardianName !== undefined
                ? String(body.guardianName).trim() || '-'
                : prev.guardianName,
            parentWhatsapp:
              body.parentWhatsapp !== undefined
                ? String(body.parentWhatsapp).trim() || '-'
                : prev.parentWhatsapp,
            address: body.address !== undefined ? String(body.address).trim() || '-' : prev.address,
            status: nextStatus,
            accountUsername: nextNisn,
            id,
          };
          db.students[idx] = nextStudent;

          const isActive = nextStatus === 'Aktif';
          const storedIdx = db.storedUsers.findIndex((u) => u.studentId === id);
          if (storedIdx !== -1) {
            db.storedUsers[storedIdx].displayName = nextStudent.fullName;
            db.storedUsers[storedIdx].username = nextStudent.nisn;
            db.storedUsers[storedIdx].isActive = isActive;
          }
          const pubIdx = db.users.findIndex((u) => u.studentId === id);
          if (pubIdx !== -1) {
            db.users[pubIdx].displayName = nextStudent.fullName;
            db.users[pubIdx].username = nextStudent.nisn;
            db.users[pubIdx].isActive = isActive;
          }

          for (const inv of db.invoices) {
            if (inv.studentId === id && inv.remainingAmount > 0) {
              inv.studentName = nextStudent.fullName;
              inv.nisn = nextStudent.nisn;
              inv.className = nextStudent.className;
            }
          }

          appendAudit(
            db,
            req.authUser!,
            'UBAH_SISWA',
            'students',
            id,
            `Memperbarui data siswa ${nextStudent.fullName}`
          );
          return nextStudent;
        });
        if (!updated) {
          res.status(404).json({ error: 'Siswa tidak ditemukan.' });
          return;
        }
        res.json(updated);
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui siswa.' });
      }
    }
  );

  app.delete(
    '/api/students/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.authUser!.role !== 'administrator') {
        res.status(403).json({ error: 'Hanya Administrator yang dapat menghapus data siswa.' });
        return;
      }
      const { id } = req.params;
      const cascadeUnpaidInvoices =
        req.query.cascade === 'true' || Boolean(req.body?.cascadeUnpaidInvoices);

      try {
        const result = await withStoreTransaction((db) => {
          const idx = db.students.findIndex((s) => s.id === id);
          if (idx === -1) {
            return { notFound: true as const };
          }
          const target = db.students[idx];
          const check = validateStudentDeletion({
            student: target,
            invoices: db.invoices,
            incomeTransactions: db.incomeTransactions,
            cascadeUnpaidInvoices,
          });
          if (!check.ok) {
            return { blocked: true as const, check };
          }

          db.students.splice(idx, 1);

          let removedUnpaidCount = 0;
          if (check.unpaidInvoiceIds.length > 0) {
            const removeSet = new Set(check.unpaidInvoiceIds);
            const beforeLen = db.invoices.length;
            db.invoices = db.invoices.filter((inv) => !removeSet.has(inv.id));
            removedUnpaidCount = beforeLen - db.invoices.length;
          }

          db.storedUsers = db.storedUsers.filter((u) => u.studentId !== id);
          db.users = db.users.filter((u) => u.studentId !== id);
          db.notifications = db.notifications.filter((n) => n.targetStudentId !== id);

          appendAudit(
            db,
            req.authUser!,
            'HAPUS_SISWA',
            'students',
            id,
            `Menghapus data siswa ${target.fullName} (NISN ${target.nisn}) beserta akun login${
              removedUnpaidCount > 0 ? ` dan ${removedUnpaidCount} tagihan belum dibayar` : ''
            }.`
          );

          return { ok: true as const, id, removedUnpaidCount };
        });

        if ('notFound' in result && result.notFound) {
          res.status(404).json({ error: 'Siswa tidak ditemukan.' });
          return;
        }
        if ('blocked' in result && result.blocked && result.check) {
          res.status(400).json({
            error: result.check.error,
            reason: result.check.reason,
            unpaidCount: result.check.unpaidCount,
          });
          return;
        }
        res.json(result);
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus siswa.' });
      }
    }
  );

  // Invoices: Single & Mass Generation (Per Anak / Per Jenjang / Per Kelas / Seluruh Siswa)
  app.post(
    '/api/invoices/bulk',
    requireAuth,
    requirePermission('invoices', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const {
        scope,
        studentId,
        gradeLevel,
        className,
        category,
        period,
        academicYear,
        semester,
        totalAmount,
        dueDate,
        allowDuplicate,
      } = req.body as {
        scope: BillingTargetScope;
        studentId?: string;
        gradeLevel?: string;
        className?: string;
        category: string;
        period: string;
        academicYear?: string;
        semester?: 'Ganjil' | 'Genap';
        totalAmount: number;
        dueDate: string;
        allowDuplicate?: boolean;
      };

      const amount = toSafeIntegerRupiah(totalAmount);
      if (!scope || !['single', 'grade', 'class', 'all'].includes(scope)) {
        res.status(400).json({ error: 'Target pembuatan tagihan tidak valid.' });
        return;
      }
      if (!category || !period || amount <= 0 || !dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
        res.status(400).json({
          error: 'Kategori, periode, nominal (>0), dan tanggal jatuh tempo (YYYY-MM-DD) wajib valid.',
        });
        return;
      }
      if (scope === 'single' && !studentId) {
        res.status(400).json({ error: 'Silakan cari dan pilih nama siswa terlebih dahulu.' });
        return;
      }

      const result = await withStoreTransaction((db) => {
        const targetYear = academicYear || db.schoolProfile.activeAcademicYear;
        const targetSem = semester || db.schoolProfile.activeSemester;

        const targets = filterStudentsByBillingScope(
          db.students,
          { scope, studentId, gradeLevel, className },
          true
        );

        if (targets.length === 0) {
          return { noTargets: true as const, created: [] as Invoice[], skippedCount: 0, duplicates: [] as Invoice[] };
        }

        const created: Invoice[] = [];
        const duplicates: Invoice[] = [];
        const nowIso = new Date().toISOString();

        for (const stu of targets) {
          if (!allowDuplicate) {
            const existing = findMatchingDuplicateInvoice(db.invoices, {
              studentId: stu.id,
              category,
              period,
              academicYear: targetYear,
            });
            if (existing) {
              duplicates.push(existing);
              continue;
            }
          }
          db.sequences.invoice += 1;
          const inv: Invoice = {
            id: `inv-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            invoiceNumber: makeTxNumber(db.settings.txPrefixInvoice, db.sequences.invoice),
            studentId: stu.id,
            studentName: stu.fullName,
            nisn: stu.nisn,
            className: stu.className,
            category,
            period,
            academicYear: targetYear,
            semester: targetSem,
            totalAmount: amount,
            paidAmount: 0,
            remainingAmount: amount,
            dueDate,
            status: dueDate < nowIso.slice(0, 10) ? 'Terlambat' : 'Belum Dibayar',
            createdBy: req.authUser!.displayName,
            isDemo: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          db.invoices.unshift(inv);
          created.push(inv);

          const notif: NotificationItem = {
            id: `notif-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            targetRole: 'siswa',
            targetStudentId: stu.id,
            title: `Tagihan Baru: ${category} (${period})`,
            message: `Tagihan ${category} periode ${period} sebesar ${formatRupiah(amount)} jatuh tempo pada ${formatTanggalIndonesia(dueDate)}.`,
            isRead: false,
            createdAt: nowIso,
          };
          db.notifications.unshift(notif);
        }

        if (created.length > 0) {
          const scopeDetail =
            scope === 'grade'
              ? `jenjang kelas ${gradeLevel}`
              : scope === 'class'
              ? `kelas ${className}`
              : scope === 'single'
              ? 'per anak'
              : 'seluruh siswa aktif';

          appendAudit(
            db,
            req.authUser!,
            'BUAT_TAGIHAN',
            'invoices',
            scope,
            `Membuat ${created.length} tagihan ${category} (${period}, ${scopeDetail}) senilai ${formatRupiah(amount)}${duplicates.length ? `, ${duplicates.length} dilewati (duplikat)` : ''}.`
          );
        }

        return { noTargets: false as const, created, skippedCount: duplicates.length, duplicates };
      });

      if (result.noTargets) {
        res.status(400).json({ error: 'Tidak ditemukan siswa aktif pada target yang dipilih.' });
        return;
      }

      if (scope === 'single' && result.created.length === 0 && result.duplicates.length > 0) {
        const dup = result.duplicates[0];
        res.status(409).json({
          error: `Tagihan ganda terdeteksi: ${dup.studentName} sudah memiliki tagihan ${dup.category} (${dup.period}) senilai ${formatRupiah(dup.totalAmount)}. Silakan edit tagihan yang sudah ada agar sesuai.`,
          code: 'DUPLICATE_INVOICE',
          duplicate: dup,
          duplicates: result.duplicates,
        });
        return;
      }

      res.status(201).json(result);
    }
  );

  // Issue Full-Year / Semester SPP Invoices (Juli-Desember & Januari-Juni) with Monthly Due Dates
  app.post(
    '/api/invoices/spp-full-year',
    requireAuth,
    requirePermission('invoices', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const {
        scope,
        studentId,
        gradeLevel,
        className,
        academicYear,
        scopePeriod,
        monthlyAmount,
        dueDay,
      } = req.body as {
        scope?: BillingTargetScope;
        studentId?: string;
        gradeLevel?: string;
        className?: string;
        academicYear?: string;
        scopePeriod?: SppYearPackageScope;
        monthlyAmount?: number;
        dueDay?: number;
      };

      if (!scope || !['single', 'grade', 'class', 'all'].includes(scope)) {
        res.status(400).json({ error: 'Target pembuatan tagihan SPP tidak valid.' });
        return;
      }
      const safeMonthly = toSafeIntegerRupiah(monthlyAmount);
      if (safeMonthly <= 0) {
        res.status(400).json({ error: 'Nominal SPP per bulan harus lebih dari Rp0.' });
        return;
      }
      const safeScopePeriod: SppYearPackageScope =
        scopePeriod === 'ganjil' || scopePeriod === 'genap' ? scopePeriod : 'full_year';
      const safeDueDay = Math.min(Math.max(1, Math.round(Number(dueDay) || 10)), 28);

      try {
        const result = await withStoreTransaction((db) => {
          const targetAy = academicYear || db.schoolProfile.activeAcademicYear;
          const prep = prepareFullAcademicYearSppInvoices({
            students: db.students,
            existingInvoices: db.invoices,
            target: { scope, studentId, gradeLevel, className },
            academicYear: targetAy,
            scopePeriod: safeScopePeriod,
            monthlyAmount: safeMonthly,
            dueDay: safeDueDay,
            createdBy: req.authUser!.displayName,
            invoicePrefix: db.settings.txPrefixInvoice,
            startingInvoiceSeq: db.sequences.invoice,
          });

          if (prep.targetStudents.length === 0) {
            throw new Error('Tidak ditemukan siswa aktif pada target yang dipilih.');
          }

          if (prep.newInvoices.length > 0) {
            db.invoices = [...prep.newInvoices, ...db.invoices];
            db.notifications = [...prep.newNotifications, ...db.notifications];
            db.sequences.invoice = prep.nextInvoiceSeq;

            const periodLabel =
              safeScopePeriod === 'ganjil'
                ? `Semester Ganjil (Jul–Des) TA ${targetAy}`
                : safeScopePeriod === 'genap'
                ? `Semester Genap (Jan–Jun) TA ${targetAy}`
                : `Full Setahun (Jul–Des & Jan–Jun) TA ${targetAy}`;

            appendAudit(
              db,
              req.authUser!,
              'TERBITKAN_SPP_SETAHUN',
              'invoices',
              scope,
              `Menerbitkan ${prep.newInvoices.length} tagihan SPP bulanan (${periodLabel}) senilai ${formatRupiah(safeMonthly)}/bln dengan jatuh tempo tetap tanggal ${safeDueDay} per bulan (${prep.skippedExistingCount} bulan sudah ada & dilewati).`
            );
          }

          return {
            created: prep.newInvoices,
            createdCount: prep.newInvoices.length,
            skippedCount: prep.skippedExistingCount,
            targetStudentCount: prep.targetStudents.length,
          };
        });

        res.status(201).json(result);
      } catch (err: unknown) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal menerbitkan tagihan SPP tahunan per bulan.',
        });
      }
    }
  );

  // Edit an existing invoice
  app.put(
    '/api/invoices/:id',
    requireAuth,
    requirePermission('invoices', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const { category, period, academicYear, semester, totalAmount, dueDate, allowDuplicate } =
        req.body as {
          category?: string;
          period?: string;
          academicYear?: string;
          semester?: 'Ganjil' | 'Genap';
          totalAmount?: number;
          dueDate?: string;
          allowDuplicate?: boolean;
        };

      try {
        const outcome = await withStoreTransaction((db) => {
          const idx = db.invoices.findIndex((i) => i.id === id);
          if (idx === -1) return { status: 404 as const, error: 'Tagihan tidak ditemukan.' };
          const prev = db.invoices[idx];

          const nextCategory = category !== undefined ? category.trim() : prev.category;
          const nextPeriod = period !== undefined ? period.trim() : prev.period;
          const nextAcademicYear = academicYear !== undefined ? academicYear.trim() : prev.academicYear;

          if (!allowDuplicate) {
            const dup = findMatchingDuplicateInvoice(db.invoices, {
              studentId: prev.studentId,
              category: nextCategory,
              period: nextPeriod,
              academicYear: nextAcademicYear,
              excludeInvoiceId: id,
            });
            if (dup) {
              return {
                status: 409 as const,
                error: `Tagihan ganda terdeteksi: ${dup.studentName} sudah memiliki tagihan ${dup.category} (${dup.period}) nomor ${dup.invoiceNumber}. Silakan edit tagihan tersebut agar sesuai.`,
                duplicate: dup,
              };
            }
          }

          const updated = applyInvoiceEdits(prev, {
            category: nextCategory,
            period: nextPeriod,
            academicYear: nextAcademicYear,
            semester,
            totalAmount,
            dueDate,
          });
          db.invoices[idx] = updated;

          appendAudit(
            db,
            req.authUser!,
            'UBAH_TAGIHAN',
            'invoices',
            id,
            `Mengubah tagihan ${updated.invoiceNumber} (${updated.studentName}) — ${updated.category} (${updated.period}).`,
            `${prev.category} | ${prev.period} | ${formatRupiah(prev.totalAmount)} | Tempo ${prev.dueDate}`,
            `${updated.category} | ${updated.period} | ${formatRupiah(updated.totalAmount)} | Tempo ${updated.dueDate}`
          );

          return { status: 200 as const, invoice: updated };
        });

        if (outcome.status === 404) {
          res.status(404).json({ error: outcome.error });
          return;
        }
        if (outcome.status === 409) {
          res.status(409).json({
            error: outcome.error,
            code: 'DUPLICATE_INVOICE',
            duplicate: outcome.duplicate,
          });
          return;
        }
        res.json(outcome.invoice);
      } catch (err: unknown) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal memperbarui tagihan.',
        });
      }
    }
  );

  // Delete an existing invoice (only when no active payments have been recorded)
  app.delete(
    '/api/invoices/:id',
    requireAuth,
    requirePermission('invoices', 'delete'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      try {
        const deleted = await withStoreTransaction((db) => {
          const idx = db.invoices.findIndex((i) => i.id === id);
          if (idx === -1) return null;
          const target = db.invoices[idx];
          validateInvoiceDeletion(target);

          const hasActivePaymentTx = db.incomeTransactions.some(
            (tx) => tx.invoiceId === id && tx.status !== 'Dibatalkan'
          );
          if (hasActivePaymentTx) {
            throw new Error(
              `Tagihan ${target.invoiceNumber} terhubung dengan transaksi pembayaran aktif. Batalkan transaksi terkait terlebih dahulu.`
            );
          }

          db.invoices.splice(idx, 1);
          appendAudit(
            db,
            req.authUser!,
            'HAPUS_TAGIHAN',
            'invoices',
            id,
            `Menghapus tagihan ${target.invoiceNumber} atas nama ${target.studentName} (${target.category} - ${target.period}) senilai ${formatRupiah(target.totalAmount)}.`
          );
          return target;
        });

        if (!deleted) {
          res.status(404).json({ error: 'Tagihan tidak ditemukan.' });
          return;
        }
        res.json({ ok: true, id });
      } catch (err: unknown) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menghapus tagihan.',
        });
      }
    }
  );

  // Recurring Automatic Billing Rules (SPP Bulanan & Daftar Ulang Tahunan)
  app.post(
    '/api/recurring-rules',
    requireAuth,
    requirePermission('invoices', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const {
        category,
        yearlyMode,
        generateMode,
        scope,
        studentId,
        gradeLevel,
        className,
        amount,
        dueDay,
        dueMonth,
        startYearMonth,
      } = req.body as {
        category?: 'SPP' | 'Daftar Ulang';
        yearlyMode?: 'lump_sum' | 'monthly_installment';
        generateMode?: 'auto_monthly' | 'full_academic_year';
        scope?: BillingTargetScope;
        studentId?: string;
        gradeLevel?: string;
        className?: string;
        amount?: number;
        dueDay?: number;
        dueMonth?: number;
        startYearMonth?: string;
      };

      const safeAmount = toSafeIntegerRupiah(amount);
      if (category !== 'SPP' && category !== 'Daftar Ulang') {
        res.status(400).json({ error: 'Kategori aturan otomatis harus SPP atau Daftar Ulang.' });
        return;
      }
      if (!scope || !['single', 'grade', 'class', 'all'].includes(scope)) {
        res.status(400).json({ error: 'Target tagihan tidak valid.' });
        return;
      }
      if (safeAmount <= 0) {
        res.status(400).json({ error: 'Nominal tagihan otomatis harus lebih dari Rp0.' });
        return;
      }
      if (!startYearMonth || !/^\d{4}-\d{2}$/.test(startYearMonth)) {
        res.status(400).json({ error: 'Bulan mulai tagihan (YYYY-MM) tidak valid.' });
        return;
      }
      if (scope === 'single' && !studentId) {
        res.status(400).json({ error: 'Silakan cari dan pilih siswa untuk target Per Anak.' });
        return;
      }
      if (scope === 'grade' && !gradeLevel) {
        res.status(400).json({ error: 'Silakan pilih jenjang kelas terlebih dahulu.' });
        return;
      }
      if (scope === 'class' && !className) {
        res.status(400).json({ error: 'Silakan pilih rombel kelas terlebih dahulu.' });
        return;
      }

      const safeDueDay = Math.min(Math.max(1, Math.round(Number(dueDay) || (category === 'SPP' ? 10 : 20))), 28);
      const safeDueMonth = category === 'Daftar Ulang'
        ? Math.min(Math.max(1, Math.round(Number(dueMonth) || 12)), 12)
        : undefined;

      try {
        const result = await withStoreTransaction((db) => {
          const nowIso = new Date().toISOString();
          db.recurringRules = db.recurringRules || [];

          const duplicateRule = db.recurringRules.find((r) => {
            if (r.category !== category || r.scope !== scope) return false;
            if (scope === 'single') return r.studentId === studentId;
            if (scope === 'grade') return r.gradeLevel === gradeLevel;
            if (scope === 'class') return r.className === className;
            return true;
          });
          if (duplicateRule) {
            return { conflict: true as const, duplicateRule };
          }

          const stu = scope === 'single' ? db.students.find((s) => s.id === studentId) : undefined;
          if (scope === 'single' && !stu) {
            throw new Error('Siswa yang dipilih tidak ditemukan.');
          }

          const rule: RecurringBillingRule = {
            id: `rec-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            category,
            frequency: category === 'SPP' ? 'monthly' : 'yearly',
            yearlyMode: category === 'Daftar Ulang' ? yearlyMode || 'lump_sum' : undefined,
            generateMode: generateMode || 'auto_monthly',
            scope,
            studentId: scope === 'single' ? studentId : undefined,
            studentName: stu?.fullName,
            gradeLevel: scope === 'grade' ? gradeLevel : undefined,
            className: scope === 'class' ? className : undefined,
            amount: safeAmount,
            dueDay: safeDueDay,
            dueMonth: safeDueMonth,
            startYearMonth,
            isActive: true,
            createdBy: req.authUser!.displayName,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

          db.recurringRules.unshift(rule);

          const scopeText =
            scope === 'single'
              ? stu?.fullName || studentId
              : scope === 'grade'
              ? `Jenjang Kelas ${gradeLevel}`
              : scope === 'class'
              ? `Kelas ${className}`
              : 'Seluruh Siswa Aktif';

          appendAudit(
            db,
            req.authUser!,
            'BUAT_ATURAN_TAGIHAN_OTOMATIS',
            'recurring_rules',
            rule.id,
            `Menetapkan tagihan otomatis ${category} (${rule.frequency === 'monthly' ? 'Bulanan' : 'Tahunan'}) sebesar ${formatRupiah(safeAmount)} untuk ${scopeText}.`
          );

          const syncResult = syncRecurringInvoicesInDb(db, undefined, req.authUser);
          return { conflict: false as const, rule, syncResult };
        });

        if (result.conflict) {
          res.status(409).json({
            error: `Aturan tagihan otomatis ${category} untuk target ini sudah ada (${formatRupiah(result.duplicateRule.amount)}). Silakan edit aturan yang sudah ada agar sesuai.`,
            code: 'DUPLICATE_RULE',
            duplicateRule: result.duplicateRule,
          });
          return;
        }

        res.status(201).json({ rule: result.rule, syncResult: result.syncResult });
      } catch (err: unknown) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menyimpan aturan tagihan otomatis.',
        });
      }
    }
  );

  app.patch(
    '/api/recurring-rules/:id',
    requireAuth,
    requirePermission('invoices', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const updates = (req.body || {}) as Partial<RecurringBillingRule>;
      if (updates.amount !== undefined && toSafeIntegerRupiah(updates.amount) <= 0) {
        res.status(400).json({ error: 'Nominal tagihan otomatis harus lebih dari Rp0.' });
        return;
      }
      if (updates.startYearMonth !== undefined && !/^\d{4}-\d{2}$/.test(updates.startYearMonth)) {
        res.status(400).json({ error: 'Bulan mulai tagihan (YYYY-MM) tidak valid.' });
        return;
      }
      if (updates.scope !== undefined && !['single', 'grade', 'class', 'all'].includes(updates.scope)) {
        res.status(400).json({ error: 'Target tagihan tidak valid.' });
        return;
      }
      if (updates.category !== undefined && updates.category !== 'SPP' && updates.category !== 'Daftar Ulang') {
        res.status(400).json({ error: 'Kategori aturan otomatis harus SPP atau Daftar Ulang.' });
        return;
      }

      try {
        const outcome = await withStoreTransaction((db) => {
          db.recurringRules = db.recurringRules || [];
          const idx = db.recurringRules.findIndex((r) => r.id === id);
          if (idx === -1) return { status: 404 as const };
          const prev = db.recurringRules[idx];

          const nextCategory = updates.category || prev.category;
          const nextScope = updates.scope || prev.scope;
          const nextStudentId = nextScope === 'single' ? (updates.studentId ?? prev.studentId) : undefined;
          const nextGradeLevel = nextScope === 'grade' ? (updates.gradeLevel ?? prev.gradeLevel) : undefined;
          const nextClassName = nextScope === 'class' ? (updates.className ?? prev.className) : undefined;

          const nextStu = nextStudentId ? db.students.find((s) => s.id === nextStudentId) : undefined;
          if (nextScope === 'single' && !nextStu) {
            throw new Error('Siswa yang dipilih tidak ditemukan.');
          }

          const duplicateRule = db.recurringRules.find((r) => {
            if (r.id === id) return false;
            if (r.category !== nextCategory || r.scope !== nextScope) return false;
            if (nextScope === 'single') return r.studentId === nextStudentId;
            if (nextScope === 'grade') return r.gradeLevel === nextGradeLevel;
            if (nextScope === 'class') return r.className === nextClassName;
            return true;
          });
          if (duplicateRule) {
            return { status: 409 as const, duplicateRule };
          }

          const nextAmount = updates.amount !== undefined ? toSafeIntegerRupiah(updates.amount) : prev.amount;
          const rawDueDay = updates.dueDay !== undefined ? Number(updates.dueDay) : prev.dueDay;
          const safeDueDay = Math.min(Math.max(1, Math.round(rawDueDay || (nextCategory === 'SPP' ? 10 : 20))), 28);
          const safeDueMonth =
            nextCategory === 'Daftar Ulang'
              ? Math.min(Math.max(1, Math.round(Number(updates.dueMonth ?? prev.dueMonth) || 12)), 12)
              : undefined;

          db.recurringRules[idx] = {
            ...prev,
            category: nextCategory,
            frequency: nextCategory === 'SPP' ? 'monthly' : 'yearly',
            yearlyMode:
              nextCategory === 'Daftar Ulang'
                ? updates.yearlyMode === 'monthly_installment' || updates.yearlyMode === 'lump_sum'
                  ? updates.yearlyMode
                  : prev.yearlyMode || 'lump_sum'
                : undefined,
            generateMode:
              updates.generateMode === 'full_academic_year' || updates.generateMode === 'auto_monthly'
                ? updates.generateMode
                : prev.generateMode,
            scope: nextScope,
            studentId: nextStudentId,
            studentName: nextScope === 'single' ? nextStu?.fullName || prev.studentName : undefined,
            gradeLevel: nextGradeLevel,
            className: nextClassName,
            amount: nextAmount,
            dueDay: safeDueDay,
            dueMonth: safeDueMonth,
            startYearMonth: updates.startYearMonth || prev.startYearMonth,
            isActive: typeof updates.isActive === 'boolean' ? updates.isActive : prev.isActive,
            id,
            updatedAt: new Date().toISOString(),
          };
          const updatedRule = db.recurringRules[idx];
          appendAudit(
            db,
            req.authUser!,
            'UBAH_ATURAN_TAGIHAN_OTOMATIS',
            'recurring_rules',
            id,
            `Memperbarui aturan tagihan otomatis ${updatedRule.category} (${formatRupiah(updatedRule.amount)} · ${updatedRule.isActive ? 'Aktif' : 'Dijeda'}).`
          );
          const syncResult = updatedRule.isActive
            ? syncRecurringInvoicesInDb(db, undefined, req.authUser)
            : { createdCount: 0, created: [] };
          return { status: 200 as const, rule: updatedRule, syncResult };
        });

        if (outcome.status === 404) {
          res.status(404).json({ error: 'Aturan tagihan otomatis tidak ditemukan.' });
          return;
        }
        if (outcome.status === 409) {
          res.status(409).json({
            error: `Aturan tagihan otomatis ${outcome.duplicateRule.category} untuk target ini sudah ada.`,
            code: 'DUPLICATE_RULE',
            duplicateRule: outcome.duplicateRule,
          });
          return;
        }
        res.json({ rule: outcome.rule, syncResult: outcome.syncResult });
      } catch (err: unknown) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal memperbarui aturan tagihan otomatis.',
        });
      }
    }
  );

  app.delete(
    '/api/recurring-rules/:id',
    requireAuth,
    requirePermission('invoices', 'delete'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const removed = await withStoreTransaction((db) => {
        db.recurringRules = db.recurringRules || [];
        const idx = db.recurringRules.findIndex((r) => r.id === id);
        if (idx === -1) return null;
        const [deleted] = db.recurringRules.splice(idx, 1);
        appendAudit(
          db,
          req.authUser!,
          'HAPUS_ATURAN_TAGIHAN_OTOMATIS',
          'recurring_rules',
          id,
          `Menghapus aturan tagihan otomatis ${deleted.category} (${formatRupiah(deleted.amount)}).`
        );
        return deleted;
      });
      if (!removed) {
        res.status(404).json({ error: 'Aturan tagihan otomatis tidak ditemukan.' });
        return;
      }
      res.json({ ok: true, id });
    }
  );

  app.post(
    '/api/recurring-rules/sync',
    requireAuth,
    requirePermission('invoices', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { asOfDate } = (req.body || {}) as { asOfDate?: string };
      const syncResult = await withStoreTransaction((db) =>
        syncRecurringInvoicesInDb(db, asOfDate, req.authUser)
      );
      res.json(syncResult);
    }
  );

  // Record Income / Staged Invoice Payment
  app.post(
    '/api/income',
    requireAuth,
    requirePermission('income', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const {
        txDate,
        invoiceId,
        studentId,
        category,
        period,
        billAmount,
        paidAmount,
        paymentMethod,
        notes,
      } = req.body;

      const safePaid = toSafeIntegerRupiah(paidAmount);
      if (safePaid <= 0 || !category || !paymentMethod) {
        res.status(400).json({ error: 'Kategori, metode pembayaran, dan nominal (>0) wajib diisi.' });
        return;
      }

      try {
        const result = await withStoreTransaction((db) => {
          const nowIso = new Date().toISOString();
          const dateStr = txDate || nowIso.slice(0, 10);
          let linkedInvoice: Invoice | undefined;
          let remainingAfter = 0;
          let resolvedBill = toSafeIntegerRupiah(billAmount) || safePaid;
          let resolvedStatus: 'Dibayar Sebagian' | 'Lunas' = 'Lunas';
          let resolvedStudentId = studentId;
          let resolvedStudentName: string | undefined;
          let resolvedNisn: string | undefined;
          let resolvedClass: string | undefined;
          let resolvedCategory = category;
          let resolvedPeriod = period || formatTanggalIndonesia(dateStr).slice(3);

          if (invoiceId) {
            const invIdx = db.invoices.findIndex((i) => i.id === invoiceId);
            if (invIdx === -1) {
              throw new Error('Tagihan yang dipilih tidak ditemukan.');
            }
            const inv = db.invoices[invIdx];
            const applied = applyPartialPaymentToInvoice(inv, safePaid, dateStr);
            db.invoices[invIdx] = applied.updatedInvoice;
            linkedInvoice = applied.updatedInvoice;
            remainingAfter = applied.remainingAfter;
            resolvedBill = inv.totalAmount;
            resolvedStatus = applied.paymentStatus;
            resolvedStudentId = inv.studentId;
            resolvedStudentName = inv.studentName;
            resolvedNisn = inv.nisn;
            resolvedClass = inv.className;
            resolvedCategory = inv.category;
            resolvedPeriod = inv.period;
          } else if (resolvedStudentId) {
            const stu = db.students.find((s) => s.id === resolvedStudentId);
            if (stu) {
              resolvedStudentName = stu.fullName;
              resolvedNisn = stu.nisn;
              resolvedClass = stu.className;
            }
          }

          db.sequences.income += 1;
          db.sequences.receipt += 1;
          const tx: IncomeTransaction = {
            id: `inc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            txNumber: makeTxNumber(db.settings.txPrefixIncome, db.sequences.income),
            txDate: dateStr,
            studentId: resolvedStudentId,
            studentName: resolvedStudentName,
            nisn: resolvedNisn,
            className: resolvedClass,
            invoiceId: linkedInvoice?.id,
            category: resolvedCategory,
            period: resolvedPeriod,
            billAmount: resolvedBill,
            paidAmount: safePaid,
            remainingAfter,
            paymentMethod,
            notes: String(notes || '').trim(),
            officerName: req.authUser!.displayName,
            officerId: req.authUser!.userId,
            status: resolvedStatus,
            receiptNumber: makeTxNumber('KWT', db.sequences.receipt),
            isDemo: false,
            createdAt: nowIso,
          };

          db.incomeTransactions.unshift(tx);

          if (resolvedStudentId) {
            db.notifications.unshift({
              id: `notif-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
              targetRole: 'siswa',
              targetStudentId: resolvedStudentId,
              title:
                resolvedStatus === 'Lunas'
                  ? `Pembayaran ${resolvedCategory} Lunas`
                  : `Pembayaran Sebagian ${resolvedCategory}`,
              message: `Pembayaran sebesar ${formatRupiah(safePaid)} (${tx.receiptNumber}) telah dicatat. Sisa tagihan: ${formatRupiah(remainingAfter)}.`,
              isRead: false,
              createdAt: nowIso,
            });
          }

          appendAudit(
            db,
            req.authUser!,
            'CATAT_PENDAPATAN',
            'income_transactions',
            tx.id,
            `Mencatat pemasukan ${tx.txNumber} (${resolvedCategory}) sebesar ${formatRupiah(safePaid)} oleh ${resolvedStudentName || 'Umum'} — Status: ${resolvedStatus}.`,
            linkedInvoice ? `Sisa sebelumnya ${formatRupiah(remainingAfter + safePaid)}` : undefined,
            `Sisa ${formatRupiah(remainingAfter)}`
          );

          return { transaction: tx, updatedInvoice: linkedInvoice };
        });

        res.status(201).json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Gagal mencatat pembayaran.';
        res.status(400).json({ error: message });
      }
    }
  );

  // Batch Income Payment (Settle all arrears, selected subset, or Full-Year SPP upfront)
  app.post(
    '/api/income/batch',
    requireAuth,
    requirePermission('income', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const {
        txDate,
        studentId,
        invoiceIds,
        paidAmount,
        paymentMethod,
        notes,
        ensureFullYearSpp,
      } = req.body as {
        txDate?: string;
        studentId?: string;
        invoiceIds?: string[];
        paidAmount?: number;
        paymentMethod?: IncomeTransaction['paymentMethod'];
        notes?: string;
        ensureFullYearSpp?: {
          academicYear?: string;
          scopePeriod?: SppYearPackageScope;
          monthlyAmount?: number;
          dueDay?: number;
        };
      };

      if (!studentId || !paymentMethod) {
        res.status(400).json({ error: 'Siswa dan metode pembayaran wajib dipilih.' });
        return;
      }

      try {
        const result = await withStoreTransaction((db) => {
          const nowIso = new Date().toISOString();
          const dateStr = txDate || nowIso.slice(0, 10);
          const stu = db.students.find((s) => s.id === studentId);
          if (!stu) {
            throw new Error('Data siswa tidak ditemukan.');
          }

          let targetInvoiceIds = Array.isArray(invoiceIds) ? [...invoiceIds] : [];
          let createdFullYearInvoicesCount = 0;

          if (ensureFullYearSpp) {
            const targetAy = ensureFullYearSpp.academicYear || db.schoolProfile.activeAcademicYear;
            const scopePeriod: SppYearPackageScope =
              ensureFullYearSpp.scopePeriod === 'ganjil' ||
              ensureFullYearSpp.scopePeriod === 'genap'
                ? ensureFullYearSpp.scopePeriod
                : 'full_year';
            const monthlyAmount = toSafeIntegerRupiah(ensureFullYearSpp.monthlyAmount);
            if (monthlyAmount <= 0) {
              throw new Error('Nominal tarif SPP per bulan harus lebih dari Rp0.');
            }
            const prep = prepareFullAcademicYearSppInvoices({
              students: db.students,
              existingInvoices: db.invoices,
              target: { scope: 'single', studentId },
              academicYear: targetAy,
              scopePeriod,
              monthlyAmount,
              dueDay: ensureFullYearSpp.dueDay || 10,
              createdBy: req.authUser!.displayName,
              invoicePrefix: db.settings.txPrefixInvoice,
              startingInvoiceSeq: db.sequences.invoice,
              referenceDateIso: dateStr,
              nowIso,
            });
            if (prep.newInvoices.length > 0) {
              db.invoices = [...prep.newInvoices, ...db.invoices];
              db.sequences.invoice = prep.nextInvoiceSeq;
              createdFullYearInvoicesCount = prep.newInvoices.length;
            }
            const openMatchingSppIds = prep.matchingInvoices
              .map((m) => db.invoices.find((inv) => inv.id === m.id) || m)
              .filter((inv) => toSafeIntegerRupiah(inv.remainingAmount) > 0)
              .map((inv) => inv.id);
            targetInvoiceIds = Array.from(new Set([...targetInvoiceIds, ...openMatchingSppIds]));
          }

          // Validate every selected invoice belongs to the selected student
          for (const invId of targetInvoiceIds) {
            const found = db.invoices.find((i) => i.id === invId);
            if (!found) {
              throw new Error(`Tagihan dengan ID ${invId} tidak ditemukan.`);
            }
            if (found.studentId !== studentId) {
              throw new Error('Semua tagihan dalam satu pembayaran harus milik siswa yang sama.');
            }
          }

          const batchResult = applyBatchPaymentsToInvoices({
            invoices: db.invoices,
            selectedInvoiceIds: targetInvoiceIds,
            paymentAmountRaw:
              targetInvoiceIds.length === 1 && paidAmount !== undefined ? paidAmount : undefined,
            referenceDateIso: dateStr,
          });

          // Share one receiptNumber across items settled together in a single parent payment
          db.sequences.receipt += 1;
          const sharedReceiptNumber = makeTxNumber('KWT', db.sequences.receipt);
          const createdTransactions: IncomeTransaction[] = [];
          const updatedInvoices: Invoice[] = [];
          const cleanNotes = String(notes || '').trim();

          for (const item of batchResult.items) {
            const idx = db.invoices.findIndex((i) => i.id === item.updatedInvoice.id);
            if (idx !== -1) {
              db.invoices[idx] = item.updatedInvoice;
            }
            updatedInvoices.push(item.updatedInvoice);

            db.sequences.income += 1;
            const tx: IncomeTransaction = {
              id: `inc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
              txNumber: makeTxNumber(db.settings.txPrefixIncome, db.sequences.income),
              txDate: dateStr,
              studentId: stu.id,
              studentName: stu.fullName,
              nisn: stu.nisn,
              className: stu.className,
              invoiceId: item.updatedInvoice.id,
              category: item.updatedInvoice.category,
              period: item.updatedInvoice.period,
              billAmount: item.updatedInvoice.totalAmount,
              paidAmount: item.appliedAmount,
              remainingAfter: item.remainingAfter,
              paymentMethod,
              notes: cleanNotes,
              officerName: req.authUser!.displayName,
              officerId: req.authUser!.userId,
              status: item.paymentStatus,
              receiptNumber: sharedReceiptNumber,
              isDemo: false,
              createdAt: nowIso,
            };
            db.incomeTransactions.unshift(tx);
            createdTransactions.push(tx);
          }

          db.notifications.unshift({
            id: `notif-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            targetRole: 'siswa',
            targetStudentId: stu.id,
            title:
              createdTransactions.length > 1
                ? `Pembayaran ${createdTransactions.length} Tagihan (${sharedReceiptNumber})`
                : `Pembayaran ${createdTransactions[0].category} ${createdTransactions[0].status}`,
            message: `Pembayaran ${createdTransactions.length} tagihan sebesar ${formatRupiah(batchResult.totalPaid)} (${sharedReceiptNumber}) telah dicatat. Sisa tagihan item ini: ${formatRupiah(batchResult.totalRemainingAfter)}.`,
            isRead: false,
            createdAt: nowIso,
          });

          appendAudit(
            db,
            req.authUser!,
            createdTransactions.length > 1 ? 'CATAT_PEMBAYARAN_GABUNGAN' : 'CATAT_PENDAPATAN',
            'income_transactions',
            createdTransactions[0].id,
            `Mencatat pembayaran ${createdTransactions.length} tagihan (${sharedReceiptNumber}) oleh ${stu.fullName} total ${formatRupiah(batchResult.totalPaid)}.`,
            undefined,
            `Sisa ${formatRupiah(batchResult.totalRemainingAfter)}`
          );

          return {
            transactions: createdTransactions,
            primaryTransaction: createdTransactions[0],
            updatedInvoices,
            totalPaid: batchResult.totalPaid,
            totalRemainingAfter: batchResult.totalRemainingAfter,
            createdFullYearInvoicesCount,
          };
        });

        res.status(201).json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Gagal mencatat pembayaran gabungan.';
        res.status(400).json({ error: message });
      }
    }
  );

  // Reverse/Cancel Income Transaction (preserving audit trail)
  app.post(
    '/api/income/:id/reverse',
    requireAuth,
    requirePermission('income', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const { reason } = req.body as { reason?: string };
      if (!reason || !reason.trim()) {
        res.status(400).json({ error: 'Alasan pembatalan transaksi wajib diisi.' });
        return;
      }

      try {
        const result = await withStoreTransaction((db) => {
          const idx = db.incomeTransactions.findIndex((t) => t.id === id);
          if (idx === -1) return null;
          const tx = db.incomeTransactions[idx];
          if (tx.status === 'Dibatalkan') {
            throw new Error('Transaksi ini sudah dibatalkan sebelumnya.');
          }

          tx.status = 'Dibatalkan';
          tx.reversalReason = reason.trim();

          if (tx.invoiceId) {
            const invIdx = db.invoices.findIndex((i) => i.id === tx.invoiceId);
            if (invIdx !== -1) {
              const inv = db.invoices[invIdx];
              const nextPaid = Math.max(0, inv.paidAmount - tx.paidAmount);
              const nextRem = Math.max(0, inv.totalAmount - nextPaid);
              inv.paidAmount = nextPaid;
              inv.remainingAmount = nextRem;
              inv.status = computeInvoiceStatus(inv.totalAmount, nextPaid, inv.dueDate);
              inv.updatedAt = new Date().toISOString();
            }
          }

          appendAudit(
            db,
            req.authUser!,
            'BATALKAN_PENDAPATAN',
            'income_transactions',
            id,
            `Membatalkan transaksi ${tx.txNumber} (${formatRupiah(tx.paidAmount)}). Alasan: ${reason.trim()}`,
            'Sah',
            'Dibatalkan'
          );

          return tx;
        });

        if (!result) {
          res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
          return;
        }
        res.json(result);
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membatalkan transaksi.' });
      }
    }
  );

  // Edit Income Transaction (Admin & Bendahara)
  app.put(
    '/api/income/:id',
    requireAuth,
    requirePermission('income', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const { txDate, paidAmount, paymentMethod, category, period, notes } = req.body as {
        txDate?: string;
        paidAmount?: number;
        paymentMethod?: PaymentMethod;
        category?: string;
        period?: string;
        notes?: string;
      };

      try {
        const outcome = await withStoreTransaction((db) => {
          const idx = db.incomeTransactions.findIndex((t) => t.id === id);
          if (idx === -1) return { status: 404 as const };
          const prev = db.incomeTransactions[idx];
          const linkedIdx = prev.invoiceId
            ? db.invoices.findIndex((inv) => inv.id === prev.invoiceId)
            : -1;
          const linkedInvoice = linkedIdx !== -1 ? db.invoices[linkedIdx] : undefined;

          const edited = applyIncomeTransactionEdit({
            transaction: prev,
            allIncomeTransactions: db.incomeTransactions,
            linkedInvoice,
            updates: { txDate, paidAmount, paymentMethod, category, period, notes },
          });

          db.incomeTransactions[idx] = edited.updatedTransaction;
          if (edited.updatedInvoice && linkedIdx !== -1) {
            db.invoices[linkedIdx] = edited.updatedInvoice;
          }

          appendAudit(
            db,
            req.authUser!,
            'UBAH_PENDAPATAN',
            'income_transactions',
            id,
            `Mengubah transaksi pendapatan ${prev.txNumber} (${edited.updatedTransaction.studentName || 'Umum'} - ${edited.updatedTransaction.category}).`,
            `${prev.txDate} | ${formatRupiah(prev.paidAmount)} | ${prev.paymentMethod}`,
            `${edited.updatedTransaction.txDate} | ${formatRupiah(edited.updatedTransaction.paidAmount)} | ${edited.updatedTransaction.paymentMethod}`
          );

          return {
            status: 200 as const,
            transaction: edited.updatedTransaction,
            updatedInvoice: edited.updatedInvoice,
          };
        });

        if (outcome.status === 404) {
          res.status(404).json({ error: 'Transaksi pendapatan tidak ditemukan.' });
          return;
        }
        res.json({
          transaction: outcome.transaction,
          updatedInvoice: outcome.updatedInvoice,
        });
      } catch (err: unknown) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal memperbarui transaksi pendapatan.',
        });
      }
    }
  );

  // Delete Income Transaction (Admin & Bendahara)
  app.delete(
    '/api/income/:id',
    requireAuth,
    requirePermission('income', 'delete'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      try {
        const outcome = await withStoreTransaction((db) => {
          const exists = db.incomeTransactions.some((t) => t.id === id);
          if (!exists) return null;

          const deleted = applyIncomeTransactionDeletion({
            targetId: id,
            incomeTransactions: db.incomeTransactions,
            invoices: db.invoices,
          });
          db.incomeTransactions = deleted.incomeTransactions;
          db.invoices = deleted.invoices;

          appendAudit(
            db,
            req.authUser!,
            'HAPUS_PENDAPATAN',
            'income_transactions',
            id,
            `Menghapus transaksi pendapatan ${deleted.deletedTransaction.txNumber} (${deleted.deletedTransaction.studentName || 'Umum'} - ${deleted.deletedTransaction.category}) senilai ${formatRupiah(deleted.deletedTransaction.paidAmount)}.`,
            formatRupiah(deleted.deletedTransaction.paidAmount),
            'Dihapus permanen'
          );

          return {
            ok: true,
            id,
            updatedInvoice: deleted.updatedInvoice,
          };
        });

        if (!outcome) {
          res.status(404).json({ error: 'Transaksi pendapatan tidak ditemukan.' });
          return;
        }
        res.json(outcome);
      } catch (err: unknown) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menghapus transaksi pendapatan.',
        });
      }
    }
  );

  // Expenses CRUD & Reversal
  app.post(
    '/api/expenses',
    requireAuth,
    requirePermission('expense', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const {
        txDate,
        category,
        recipientName,
        description,
        amount,
        paymentMethod,
        fundingSource,
        proofImage,
        notes,
      } = req.body;

      const safeAmount = toSafeIntegerRupiah(amount);
      if (!category || !recipientName || !description || safeAmount <= 0) {
        res.status(400).json({ error: 'Kategori, penerima, uraian, dan nominal (>0) wajib diisi.' });
        return;
      }

      const created = await withStoreTransaction((db) => {
        const nowIso = new Date().toISOString();
        db.sequences.expense += 1;
        const tx: ExpenseTransaction = {
          id: `exp-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          txNumber: makeTxNumber(db.settings.txPrefixExpense, db.sequences.expense),
          txDate: txDate || nowIso.slice(0, 10),
          category,
          recipientName: String(recipientName).trim(),
          description: String(description).trim(),
          amount: safeAmount,
          paymentMethod: paymentMethod || 'Tunai',
          fundingSource: fundingSource || 'Kas Utama Sekolah',
          proofImage: proofImage || undefined,
          officerName: req.authUser!.displayName,
          officerId: req.authUser!.userId,
          notes: String(notes || '').trim(),
          status: 'Sah',
          isDemo: false,
          createdAt: nowIso,
        };
        db.expenseTransactions.unshift(tx);
        appendAudit(
          db,
          req.authUser!,
          'CATAT_PENGELUARAN',
          'expense_transactions',
          tx.id,
          `Mencatat pengeluaran ${tx.txNumber} (${category}) sebesar ${formatRupiah(safeAmount)} kepada ${tx.recipientName}.`
        );
        return tx;
      });

      res.status(201).json(created);
    }
  );

  app.post(
    '/api/expenses/:id/reverse',
    requireAuth,
    requirePermission('expense', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const { reason } = req.body as { reason?: string };
      if (!reason || !reason.trim()) {
        res.status(400).json({ error: 'Alasan pembatalan pengeluaran wajib diisi.' });
        return;
      }
      try {
        const result = await withStoreTransaction((db) => {
          const idx = db.expenseTransactions.findIndex((t) => t.id === id);
          if (idx === -1) return null;
          const exp = db.expenseTransactions[idx];
          if (exp.status === 'Dibatalkan') {
            throw new Error('Transaksi pengeluaran ini sudah dibatalkan sebelumnya.');
          }
          exp.status = 'Dibatalkan';
          exp.reversalReason = reason.trim();
          appendAudit(
            db,
            req.authUser!,
            'BATALKAN_PENGELUARAN',
            'expense_transactions',
            id,
            `Membatalkan pengeluaran ${exp.txNumber}. Alasan: ${reason.trim()}`,
            'Sah',
            'Dibatalkan'
          );
          return exp;
        });
        if (!result) {
          res.status(404).json({ error: 'Transaksi pengeluaran tidak ditemukan.' });
          return;
        }
        res.json(result);
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membatalkan pengeluaran.' });
      }
    }
  );

  // Edit Expense Transaction (Admin & Bendahara)
  app.put(
    '/api/expenses/:id',
    requireAuth,
    requirePermission('expense', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const {
        txDate,
        category,
        recipientName,
        description,
        amount,
        paymentMethod,
        fundingSource,
        proofImage,
        notes,
      } = req.body as {
        txDate?: string;
        category?: string;
        recipientName?: string;
        description?: string;
        amount?: number;
        paymentMethod?: PaymentMethod;
        fundingSource?: string;
        proofImage?: string | null;
        notes?: string;
      };

      try {
        const updated = await withStoreTransaction((db) => {
          const idx = db.expenseTransactions.findIndex((t) => t.id === id);
          if (idx === -1) return null;
          const prev = db.expenseTransactions[idx];
          const nextExp = applyExpenseTransactionEdit({
            expense: prev,
            updates: {
              txDate,
              category,
              recipientName,
              description,
              amount,
              paymentMethod,
              fundingSource,
              proofImage,
              notes,
            },
          });
          db.expenseTransactions[idx] = nextExp;

          appendAudit(
            db,
            req.authUser!,
            'UBAH_PENGELUARAN',
            'expense_transactions',
            id,
            `Mengubah transaksi pengeluaran ${prev.txNumber} (${nextExp.category} - ${nextExp.recipientName}).`,
            `${prev.txDate} | ${formatRupiah(prev.amount)} | ${prev.description}`,
            `${nextExp.txDate} | ${formatRupiah(nextExp.amount)} | ${nextExp.description}`
          );
          return nextExp;
        });

        if (!updated) {
          res.status(404).json({ error: 'Transaksi pengeluaran tidak ditemukan.' });
          return;
        }
        res.json(updated);
      } catch (err: unknown) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal memperbarui transaksi pengeluaran.',
        });
      }
    }
  );

  // Delete Expense Transaction (Admin & Bendahara)
  app.delete(
    '/api/expenses/:id',
    requireAuth,
    requirePermission('expense', 'delete'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const deleted = await withStoreTransaction((db) => {
        const idx = db.expenseTransactions.findIndex((t) => t.id === id);
        if (idx === -1) return null;
        const [removed] = db.expenseTransactions.splice(idx, 1);
        appendAudit(
          db,
          req.authUser!,
          'HAPUS_PENGELUARAN',
          'expense_transactions',
          id,
          `Menghapus pengeluaran ${removed.txNumber} (${removed.category} - ${removed.recipientName}) senilai ${formatRupiah(removed.amount)}.`,
          formatRupiah(removed.amount),
          'Dihapus permanen'
        );
        return removed;
      });
      if (!deleted) {
        res.status(404).json({ error: 'Transaksi pengeluaran tidak ditemukan.' });
        return;
      }
      res.json({ ok: true, id });
    }
  );

  // Cash Adjustments
  app.post(
    '/api/adjustments',
    requireAuth,
    requirePermission('cash_adjustment', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { adjDate, type, amount, direction, reason, notes } = req.body as {
        adjDate?: string;
        type: CashAdjustment['type'];
        amount: number;
        direction?: 'in' | 'out';
        reason: string;
        notes?: string;
      };
      const absAmount = Math.abs(toSafeIntegerRupiah(amount));
      if (!type || absAmount <= 0 || !reason?.trim()) {
        res.status(400).json({ error: 'Jenis penyesuaian, nominal (>0), dan alasan wajib diisi.' });
        return;
      }

      const signedAmount =
        type === 'Pengurangan Saldo' || direction === 'out' ? -absAmount : absAmount;

      const created = await withStoreTransaction((db) => {
        const nowIso = new Date().toISOString();
        db.sequences.adjustment += 1;
        const adj: CashAdjustment = {
          id: `adj-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          adjNumber: makeTxNumber(db.settings.txPrefixAdjustment, db.sequences.adjustment),
          adjDate: adjDate || nowIso.slice(0, 10),
          type,
          signedAmount,
          reason: reason.trim(),
          notes: String(notes || '').trim(),
          officerId: req.authUser!.userId,
          officerName: req.authUser!.displayName,
          approvedByAdmin: req.authUser!.role === 'administrator',
          isDemo: false,
          createdAt: nowIso,
        };
        db.cashAdjustments.unshift(adj);
        appendAudit(
          db,
          req.authUser!,
          'PENYESUAIAN_KAS',
          'cash_adjustments',
          adj.id,
          `Penyesuaian kas ${adj.adjNumber} (${type}) sebesar ${formatRupiah(signedAmount)}: ${reason.trim()}`
        );
        return adj;
      });
      res.status(201).json(created);
    }
  );

  // WhatsApp Logging & Optional Business Cloud API
  app.post(
    '/api/whatsapp/log',
    requireAuth,
    requirePermission('whatsapp', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { studentId, studentName, phone, messageType, messagePreview } = req.body;
      if (!studentId || !phone || !messagePreview) {
        res.status(400).json({ error: 'Data siswa, nomor WhatsApp, dan isi pesan wajib diisi.' });
        return;
      }
      const clickUrl = buildWhatsAppClickToChatUrl(phone, messagePreview);
      const log = await withStoreTransaction((db) => {
        const entry: WhatsAppLog = {
          id: `wa-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          studentId,
          studentName: studentName || '-',
          phone,
          messageType: messageType || 'Pengingat',
          channel: 'Click-to-Chat',
          deliveryStatus: 'Link Click-to-Chat Dibuka',
          messagePreview: String(messagePreview).slice(0, 1000),
          sentByName: req.authUser!.displayName,
          createdAt: new Date().toISOString(),
        };
        db.whatsappLogs.unshift(entry);
        appendAudit(
          db,
          req.authUser!,
          'WHATSAPP_REMINDER',
          'whatsapp_logs',
          entry.id,
          `Menyiapkan pesan WhatsApp (${entry.messageType}) ke ${entry.studentName} (${entry.phone}).`
        );
        return entry;
      });
      res.status(201).json({ log, clickUrl });
    }
  );

  app.post(
    '/api/whatsapp/send-cloud',
    requireAuth,
    requirePermission('whatsapp', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { studentId, studentName, phone, messageType, messagePreview } = req.body;
      const token = process.env.WHATSAPP_CLOUD_TOKEN;
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

      if (!token || !phoneNumberId) {
        res.status(400).json({
          error:
            'WhatsApp Business Cloud API belum dikonfigurasi pada server (WHATSAPP_CLOUD_TOKEN & WHATSAPP_PHONE_NUMBER_ID belum diatur). Gunakan tombol WhatsApp Click-to-Chat.',
        });
        return;
      }

      const toPhone = normalizeWhatsAppNumber(String(phone || ''));
      if (!toPhone) {
        res.status(400).json({ error: 'Nomor WhatsApp orang tua tidak valid.' });
        return;
      }

      try {
        const metaResp = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: toPhone,
              type: 'text',
              text: { body: String(messagePreview || '') },
            }),
          }
        );

        const metaData = await metaResp.json();
        const statusText = metaResp.ok
          ? 'Terkirim via WhatsApp Cloud API'
          : `Gagal Cloud API (${metaResp.status})`;

        const log = await withStoreTransaction((db) => {
          const entry: WhatsAppLog = {
            id: `wa-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            studentId: studentId || '-',
            studentName: studentName || '-',
            phone: toPhone,
            messageType: messageType || 'Pengingat',
            channel: 'WhatsApp Cloud API',
            deliveryStatus: statusText,
            messagePreview: String(messagePreview || '').slice(0, 1000),
            sentByName: req.authUser!.displayName,
            createdAt: new Date().toISOString(),
          };
          db.whatsappLogs.unshift(entry);
          return entry;
        });

        if (!metaResp.ok) {
          res.status(502).json({ error: 'Meta Cloud API menolak pengiriman.', details: metaData, log });
          return;
        }

        res.json({ ok: true, log, metaData });
      } catch (err) {
        console.error('WhatsApp Cloud API error:', err);
        res.status(500).json({ error: 'Terjadi kesalahan saat menghubungi WhatsApp Business Cloud API.' });
      }
    }
  );

  // User Accounts Management & Password Reset
  app.post(
    '/api/users',
    requireAuth,
    requirePermission('users', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { username, displayName, email, role, password, studentId } = req.body as {
        username?: string;
        displayName?: string;
        email?: string;
        role?: UserRole;
        password?: string;
        studentId?: string;
      };
      if (req.authUser!.role === 'bendahara' && role !== 'siswa') {
        res.status(403).json({ error: 'Bendahara hanya berwenang mengelola akun siswa.' });
        return;
      }

      try {
        const created = await withStoreTransaction((db) => {
          const validation = validateUserAccountPayload({
            mode: 'create',
            existingUsers: db.storedUsers,
            username,
            displayName,
            email,
            role,
            password,
          });
          if (!validation.ok) {
            throw new Error(validation.error);
          }
          const cleanStudentId =
            validation.role === 'siswa' && studentId ? String(studentId).trim() : undefined;
          if (cleanStudentId && !db.students.some((s) => s.id === cleanStudentId)) {
            throw new Error('Data siswa yang ditautkan tidak ditemukan.');
          }
          const creds = hashPassword(validation.password!);
          const id = `usr-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
          const nowIso = new Date().toISOString();
          db.storedUsers.push({
            id,
            username: validation.username,
            displayName: validation.displayName,
            email: validation.email,
            role: validation.role,
            studentId: cleanStudentId,
            isActive: true,
            createdAt: nowIso,
            passwordHash: creds.hash,
            passwordSalt: creds.salt,
          });
          const pub: UserAccount = {
            id,
            username: validation.username,
            displayName: validation.displayName,
            email: validation.email,
            role: validation.role,
            studentId: cleanStudentId,
            isActive: true,
            createdAt: nowIso,
          };
          db.users.push(pub);
          appendAudit(
            db,
            req.authUser!,
            'BUAT_AKUN',
            'users',
            id,
            `Membuat akun ${pub.username} dengan peran ${pub.role}.`
          );
          return pub;
        });
        res.status(201).json(created);
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat akun.' });
      }
    }
  );

  app.put(
    '/api/users/:id',
    requireAuth,
    requirePermission('users', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const { username, displayName, email, role, password, studentId, isActive } = req.body as {
        username?: string;
        displayName?: string;
        email?: string;
        role?: UserRole;
        password?: string;
        studentId?: string;
        isActive?: boolean;
      };

      try {
        const updated = await withStoreTransaction((db) => {
          const target = db.storedUsers.find((u) => u.id === id);
          if (!target) {
            throw new Error('Akun pengguna tidak ditemukan.');
          }
          const validation = validateUserAccountPayload({
            mode: 'edit',
            existingUsers: db.storedUsers,
            targetUserId: target.id,
            username: username ?? target.username,
            displayName: displayName ?? target.displayName,
            email: email !== undefined ? email : target.email,
            role: role ?? target.role,
            password,
          });
          if (!validation.ok) {
            throw new Error(validation.error);
          }

          const nextIsActive = typeof isActive === 'boolean' ? isActive : target.isActive;
          const safety = validateUserDeleteOrDemote({
            action: 'edit',
            actorUserId: req.authUser!.userId,
            targetUser: target,
            nextRole: validation.role,
            nextIsActive,
            allUsers: db.storedUsers,
          });
          if (!safety.ok) {
            throw new Error(safety.error);
          }

          const cleanStudentId =
            validation.role === 'siswa'
              ? (studentId !== undefined ? String(studentId).trim() || undefined : target.studentId)
              : undefined;
          if (cleanStudentId && !db.students.some((s) => s.id === cleanStudentId)) {
            throw new Error('Data siswa yang ditautkan tidak ditemukan.');
          }

          const beforeSummary = `${target.username} (${target.role}, ${target.isActive ? 'Aktif' : 'Nonaktif'})`;
          const nowIso = new Date().toISOString();

          target.username = validation.username;
          target.displayName = validation.displayName;
          target.email = validation.email;
          target.role = validation.role;
          target.studentId = cleanStudentId;
          target.isActive = nextIsActive;
          target.updatedAt = nowIso;

          if (validation.password) {
            const creds = hashPassword(validation.password);
            target.passwordHash = creds.hash;
            target.passwordSalt = creds.salt;
          }

          const { passwordHash: _h, passwordSalt: _s, ...pub } = target;
          const pubIdx = db.users.findIndex((u) => u.id === target.id);
          if (pubIdx >= 0) {
            db.users[pubIdx] = pub;
          } else {
            db.users.push(pub);
          }

          appendAudit(
            db,
            req.authUser!,
            'UBAH_AKUN',
            'users',
            target.id,
            `Memperbarui akun ${target.username} (${target.role}).`,
            beforeSummary,
            `${target.username} (${target.role}, ${target.isActive ? 'Aktif' : 'Nonaktif'})`
          );
          return pub;
        });
        res.json(updated);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Gagal memperbarui akun.';
        const status = msg.includes('tidak ditemukan') ? 404 : 400;
        res.status(status).json({ error: msg });
      }
    }
  );

  app.delete(
    '/api/users/:id',
    requireAuth,
    requirePermission('users', 'delete'),
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      try {
        const removed = await withStoreTransaction((db) => {
          const idx = db.storedUsers.findIndex((u) => u.id === id);
          if (idx < 0) {
            throw new Error('Akun pengguna tidak ditemukan.');
          }
          const target = db.storedUsers[idx];
          const safety = validateUserDeleteOrDemote({
            action: 'delete',
            actorUserId: req.authUser!.userId,
            targetUser: target,
            allUsers: db.storedUsers,
          });
          if (!safety.ok) {
            throw new Error(safety.error);
          }
          db.storedUsers.splice(idx, 1);
          db.users = db.users.filter((u) => u.id !== id);
          appendAudit(
            db,
            req.authUser!,
            'HAPUS_AKUN',
            'users',
            id,
            `Menghapus akun ${target.username} (${target.displayName} · ${target.role}).`
          );
          return { ok: true, id };
        });
        res.json(removed);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Gagal menghapus akun.';
        const status = msg.includes('tidak ditemukan') ? 404 : 400;
        res.status(status).json({ error: msg });
      }
    }
  );

  app.post(
    '/api/users/:id/reset-password',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      const { newPassword } = req.body as { newPassword?: string };
      if (!newPassword || newPassword.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }
      try {
        await withStoreTransaction((db) => {
          const target = db.storedUsers.find((u) => u.id === id);
          if (!target) throw new Error('Akun pengguna tidak ditemukan.');
          if (req.authUser!.role === 'bendahara' && target.role !== 'siswa') {
            throw new Error('Bendahara hanya berwenang mereset password akun siswa.');
          }
          if (req.authUser!.role !== 'administrator' && req.authUser!.role !== 'bendahara') {
            throw new Error('Tidak memiliki otorisasi reset password.');
          }
          const creds = hashPassword(newPassword);
          target.passwordHash = creds.hash;
          target.passwordSalt = creds.salt;
          target.updatedAt = new Date().toISOString();
          appendAudit(
            db,
            req.authUser!,
            'RESET_PASSWORD',
            'users',
            id,
            `Mereset password akun ${target.username} (${target.role}).`
          );
        });
        res.json({ ok: true });
      } catch (err: unknown) {
        res.status(403).json({ error: err instanceof Error ? err.message : 'Gagal mereset password.' });
      }
    }
  );

  app.patch(
    '/api/users/:id/toggle-active',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.params;
      try {
        const updated = await withStoreTransaction((db) => {
          const target = db.storedUsers.find((u) => u.id === id);
          if (!target) throw new Error('Akun tidak ditemukan.');
          if (req.authUser!.role === 'bendahara' && target.role !== 'siswa') {
            throw new Error('Bendahara hanya dapat mengaktifkan/menonaktifkan akun siswa.');
          }
          if (req.authUser!.role !== 'administrator' && req.authUser!.role !== 'bendahara') {
            throw new Error('Tidak memiliki otorisasi.');
          }
          if (target.id === req.authUser!.userId) {
            throw new Error('Tidak dapat menonaktifkan akun sendiri.');
          }
          target.isActive = !target.isActive;
          const pub = db.users.find((u) => u.id === id);
          if (pub) pub.isActive = target.isActive;
          appendAudit(
            db,
            req.authUser!,
            'UBAH_STATUS_AKUN',
            'users',
            id,
            `${target.isActive ? 'Mengaktifkan' : 'Menonaktifkan'} akun ${target.username}.`
          );
          return { id: target.id, isActive: target.isActive };
        });
        res.json(updated);
      } catch (err: unknown) {
        res.status(403).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui status akun.' });
      }
    }
  );

  // Settings & Backup/Restore (Administrator only)
  app.put(
    '/api/settings',
    requireAuth,
    requirePermission('settings', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body || {}) as Record<string, unknown>;
      if (body.classes !== undefined) {
        const cleanedClasses = Array.isArray(body.classes) ? dedupeCleanStringList(body.classes) : [];
        if (cleanedClasses.length === 0) {
          res.status(400).json({ error: 'Minimal harus tersisa satu kelas aktif.' });
          return;
        }
      }
      if (body.academicYears !== undefined) {
        const cleanedYears = Array.isArray(body.academicYears)
          ? dedupeCleanStringList(body.academicYears)
          : [];
        if (cleanedYears.length === 0) {
          res.status(400).json({ error: 'Minimal harus tersisa satu tahun pelajaran aktif.' });
          return;
        }
      }

      const updated = await withStoreTransaction((db) => {
        const prev = db.settings;
        const cleanStringList = (val: unknown, fallback: string[]) => {
          if (!Array.isArray(val)) return fallback;
          const cleaned = dedupeCleanStringList(val);
          return cleaned.length > 0 ? cleaned : fallback;
        };

        const nextClasses = cleanStringList(body.classes, prev.classes);
        const nextAcademicYears = cleanStringList(body.academicYears, prev.academicYears);

        const renameClass =
          body.renameClass && typeof body.renameClass === 'object'
            ? (body.renameClass as { from?: string; to?: string })
            : null;
        if (renameClass?.from && renameClass?.to && renameClass.from !== renameClass.to) {
          for (const stu of db.students) {
            if (stu.className === renameClass.from) {
              stu.className = renameClass.to;
            }
          }
          for (const inv of db.invoices) {
            if (inv.className === renameClass.from) {
              inv.className = renameClass.to;
            }
          }
        }

        const renameAcademicYear =
          body.renameAcademicYear && typeof body.renameAcademicYear === 'object'
            ? (body.renameAcademicYear as { from?: string; to?: string })
            : null;
        if (
          renameAcademicYear?.from &&
          renameAcademicYear?.to &&
          renameAcademicYear.from !== renameAcademicYear.to
        ) {
          if (db.schoolProfile.activeAcademicYear === renameAcademicYear.from) {
            db.schoolProfile.activeAcademicYear = renameAcademicYear.to;
          }
          for (const stu of db.students) {
            if (stu.academicYear === renameAcademicYear.from) {
              stu.academicYear = renameAcademicYear.to;
            }
          }
          for (const inv of db.invoices) {
            if (inv.academicYear === renameAcademicYear.from) {
              inv.academicYear = renameAcademicYear.to;
            }
          }
        } else if (!nextAcademicYears.includes(db.schoolProfile.activeAcademicYear)) {
          db.schoolProfile.activeAcademicYear = nextAcademicYears[0];
        }

        db.settings = {
          ...prev,
          incomeCategories: cleanStringList(body.incomeCategories, prev.incomeCategories),
          expenseCategories: cleanStringList(body.expenseCategories, prev.expenseCategories),
          classes: nextClasses,
          academicYears: nextAcademicYears,
          txPrefixIncome:
            body.txPrefixIncome !== undefined
              ? String(body.txPrefixIncome).trim() || prev.txPrefixIncome
              : prev.txPrefixIncome,
          txPrefixExpense:
            body.txPrefixExpense !== undefined
              ? String(body.txPrefixExpense).trim() || prev.txPrefixExpense
              : prev.txPrefixExpense,
          txPrefixInvoice:
            body.txPrefixInvoice !== undefined
              ? String(body.txPrefixInvoice).trim() || prev.txPrefixInvoice
              : prev.txPrefixInvoice,
          txPrefixAdjustment:
            body.txPrefixAdjustment !== undefined
              ? String(body.txPrefixAdjustment).trim() || prev.txPrefixAdjustment
              : prev.txPrefixAdjustment,
          whatsappTemplateBilling:
            body.whatsappTemplateBilling !== undefined
              ? String(body.whatsappTemplateBilling)
              : prev.whatsappTemplateBilling,
          whatsappTemplateReceipt:
            body.whatsappTemplateReceipt !== undefined
              ? String(body.whatsappTemplateReceipt)
              : prev.whatsappTemplateReceipt,
          whatsappCloudConfigured: Boolean(
            process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
          ),
          demoMode: typeof body.demoMode === 'boolean' ? body.demoMode : prev.demoMode,
        };
        appendAudit(
          db,
          req.authUser!,
          'UBAH_PENGATURAN',
          'system_settings',
          'settings',
          'Memperbarui pengaturan sistem dan daftar master sekolah.'
        );
        return db.settings;
      });
      res.json(updated);
    }
  );

  app.post(
    '/api/notifications/mark-read',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const { id } = req.body as { id?: string };
      await withStoreTransaction((db) => {
        for (const n of db.notifications) {
          if (id && n.id !== id) continue;
          if (req.authUser!.role === 'siswa' && n.targetStudentId !== req.authUser!.studentId) {
            continue;
          }
          n.isRead = true;
        }
      });
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/admin/audit-download',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const { reportName } = req.body as { reportName?: string };
      await withStoreTransaction((db) => {
        appendAudit(
          db,
          req.authUser!,
          'UNDUH_LAPORAN',
          'reports',
          'export',
          `Mengunduh laporan: ${reportName || 'Laporan Keuangan'}.`
        );
      });
      res.json({ ok: true });
    }
  );

  app.get(
    '/api/admin/backup',
    requireAuth,
    requirePermission('settings', 'export'),
    (_req: AuthenticatedRequest, res) => {
      const db = getDbSnapshot();
      res.json({
        exportedAt: new Date().toISOString(),
        app: 'SIAK AL IKHLASH',
        data: db,
      });
    }
  );

  app.post(
    '/api/admin/restore',
    requireAuth,
    requirePermission('settings', 'write'),
    async (req: AuthenticatedRequest, res) => {
      const payload = req.body?.data as PersistedDatabase | undefined;
      if (
        !payload ||
        !payload.schoolProfile ||
        !Array.isArray(payload.storedUsers) ||
        !Array.isArray(payload.students) ||
        !Array.isArray(payload.invoices)
      ) {
        res.status(400).json({ error: 'Berkas backup tidak valid.' });
        return;
      }
      await replaceDatabaseFromBackup(payload);
      embeddingCache.clear();
      await withStoreTransaction((db) => {
        appendAudit(
          db,
          req.authUser!,
          'RESTORE_DATABASE',
          'system_settings',
          'backup',
          'Memulihkan database dari berkas cadangan.'
        );
      });
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/admin/reset-demo',
    requireAuth,
    requirePermission('settings', 'write'),
    async (_req: AuthenticatedRequest, res) => {
      const fresh = await resetDatabaseToSeed();
      embeddingCache.clear();
      res.json({ ok: true, schoolProfile: fresh.schoolProfile });
    }
  );

  // Administrator-only bulk clear for Tagihan, Pendapatan, Pengeluaran, or Laporan Keuangan
  app.post(
    '/api/admin/clear-data',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.authUser!.role !== 'administrator') {
        res.status(403).json({
          error: 'Akses ditolak. Hanya Administrator yang dapat membersihkan seluruh isi data.',
        });
        return;
      }

      const { scope } = (req.body || {}) as { scope?: string };
      if (
        scope !== 'invoices' &&
        scope !== 'income' &&
        scope !== 'expense' &&
        scope !== 'reports'
      ) {
        res.status(400).json({
          error: 'Target pembersihan data tidak valid (pilih tagihan, pendapatan, pengeluaran, atau laporan).',
        });
        return;
      }

      const typedScope: FinancialClearScope = scope;
      const result = await withStoreTransaction((db) => {
        const cleared = clearFinancialCollections({
          scope: typedScope,
          invoices: db.invoices,
          recurringRules: db.recurringRules || [],
          incomeTransactions: db.incomeTransactions,
          expenseTransactions: db.expenseTransactions,
          cashAdjustments: db.cashAdjustments,
        });

        db.invoices = cleared.invoices;
        db.recurringRules = cleared.recurringRules;
        db.incomeTransactions = cleared.incomeTransactions;
        db.expenseTransactions = cleared.expenseTransactions;
        db.cashAdjustments = cleared.cashAdjustments;

        const auditLabels: Record<
          FinancialClearScope,
          { action: string; resource: string; detail: string }
        > = {
          invoices: {
            action: 'BERSIHKAN_TAGIHAN',
            resource: 'invoices',
            detail: `Membersihkan seluruh tagihan (${cleared.clearedCounts.invoices} tagihan & ${cleared.clearedCounts.recurringRules} aturan otomatis).`,
          },
          income: {
            action: 'BERSIHKAN_PENDAPATAN',
            resource: 'income_transactions',
            detail: `Membersihkan seluruh transaksi pendapatan (${cleared.clearedCounts.incomeTransactions} transaksi) dan mereset saldo pembayaran tagihan.`,
          },
          expense: {
            action: 'BERSIHKAN_PENGELUARAN',
            resource: 'expense_transactions',
            detail: `Membersihkan seluruh transaksi pengeluaran (${cleared.clearedCounts.expenseTransactions} transaksi).`,
          },
          reports: {
            action: 'BERSIHKAN_LAPORAN_KEUANGAN',
            resource: 'reports',
            detail: `Membersihkan seluruh data laporan keuangan (${cleared.clearedCounts.invoices} tagihan, ${cleared.clearedCounts.incomeTransactions} pemasukan, ${cleared.clearedCounts.expenseTransactions} pengeluaran, ${cleared.clearedCounts.cashAdjustments} penyesuaian kas).`,
          },
        };

        const meta = auditLabels[typedScope];
        appendAudit(
          db,
          req.authUser!,
          meta.action,
          meta.resource,
          typedScope,
          meta.detail
        );
        return cleared.clearedCounts;
      });

      embeddingCache.clear();
      res.json({ ok: true, scope: typedScope, clearedCounts: result });
    }
  );

  // Smart Search & Match using gemini-embedding-2 (text + optional image multimodal embedding!)
  app.post('/api/gemini/smart-search', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { queryText, imageBase64, imageMimeType } = req.body as {
      queryText?: string;
      imageBase64?: string;
      imageMimeType?: string;
    };

    if ((!queryText || !queryText.trim()) && !imageBase64) {
      res.status(400).json({ error: 'Masukkan kata kunci pencarian atau unggah gambar nota/kuitansi.' });
      return;
    }

    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY belum tersedia di server untuk Pencarian Cerdas Semantik.',
      });
      return;
    }

    try {
      const db = getDbSnapshot();
      const scoped = filterStateForRole(db, req.authUser!);

      // Build searchable corpus respecting RBAC
      const candidates: Array<{
        id: string;
        type: 'Siswa' | 'Tagihan' | 'Pendapatan' | 'Pengeluaran';
        title: string;
        subtitle: string;
        amount?: number;
        text: string;
      }> = [];

      for (const stu of scoped.students) {
        candidates.push({
          id: stu.id,
          type: 'Siswa',
          title: stu.fullName,
          subtitle: `NISN ${stu.nisn} · Kelas ${stu.className} · Wali: ${stu.guardianName}`,
          text: `Siswa ${stu.fullName} NIS ${stu.nis} NISN ${stu.nisn} Kelas ${stu.className} Wali ${stu.guardianName} Status ${stu.status}`,
        });
      }
      for (const inv of scoped.invoices) {
        candidates.push({
          id: inv.id,
          type: 'Tagihan',
          title: `${inv.invoiceNumber} · ${inv.category} (${inv.period})`,
          subtitle: `${inv.studentName} (${inv.className}) · Status ${inv.status}`,
          amount: inv.remainingAmount,
          text: `Tagihan ${inv.invoiceNumber} ${inv.category} periode ${inv.period} siswa ${inv.studentName} NISN ${inv.nisn} kelas ${inv.className} status ${inv.status} total ${inv.totalAmount} sisa ${inv.remainingAmount}`,
        });
      }
      for (const inc of scoped.incomeTransactions) {
        candidates.push({
          id: inc.id,
          type: 'Pendapatan',
          title: `${inc.txNumber} · ${inc.category} (${inc.receiptNumber})`,
          subtitle: `${inc.studentName || 'Umum'} · ${inc.paymentMethod} · ${inc.notes}`,
          amount: inc.paidAmount,
          text: `Pemasukan pendapatan ${inc.txNumber} kuitansi ${inc.receiptNumber} ${inc.category} ${inc.period} siswa ${inc.studentName || 'Umum'} metode ${inc.paymentMethod} nominal ${inc.paidAmount} catatan ${inc.notes}`,
        });
      }
      for (const exp of scoped.expenseTransactions) {
        candidates.push({
          id: exp.id,
          type: 'Pengeluaran',
          title: `${exp.txNumber} · ${exp.category}`,
          subtitle: `${exp.recipientName} · ${exp.description}`,
          amount: exp.amount,
          text: `Pengeluaran belanja nota ${exp.txNumber} kategori ${exp.category} penerima ${exp.recipientName} uraian ${exp.description} nominal ${exp.amount} sumber ${exp.fundingSource} catatan ${exp.notes}`,
        });
      }

      if (candidates.length === 0) {
        res.json({ results: [], model: 'gemini-embedding-2' });
        return;
      }

      // Build query embedding (multimodal if image provided)
      const queryParts: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
      if (queryText?.trim()) {
        queryParts.push(queryText.trim());
      }
      if (imageBase64 && imageMimeType) {
        queryParts.push({
          inlineData: {
            data: imageBase64,
            mimeType: imageMimeType,
          },
        });
      }

      const queryEmbedRes = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: queryParts.length === 1 ? queryParts[0] : [{ role: 'user', parts: queryParts.map((p) => (typeof p === 'string' ? { text: p } : p)) }],
      });

      const queryVector = queryEmbedRes.embeddings?.[0]?.values || [];
      if (!queryVector.length) {
        res.status(502).json({ error: 'Gagal menghasilkan vektor embedding pencarian.' });
        return;
      }

      // Embed uncached candidate records in batches
      const toEmbed = candidates.filter((c) => {
        const cached = embeddingCache.get(c.id);
        return !cached || cached.text !== c.text;
      });

      if (toEmbed.length > 0) {
        const batchRes = await ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: toEmbed.map((c) => c.text),
        });
        toEmbed.forEach((c, idx) => {
          const vec = batchRes.embeddings?.[idx]?.values;
          if (vec?.length) {
            embeddingCache.set(c.id, { text: c.text, vector: vec });
          }
        });
      }

      const ranked = candidates
        .map((c) => {
          const vec = embeddingCache.get(c.id)?.vector || [];
          const score = computeCosineSimilarity(queryVector, vec);
          return {
            id: c.id,
            type: c.type,
            title: c.title,
            subtitle: c.subtitle,
            amount: c.amount,
            similarity: Number(score.toFixed(4)),
          };
        })
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, 10);

      res.json({ results: ranked, model: 'gemini-embedding-2' });
    } catch (err: unknown) {
      console.error('Gemini Smart Search error:', err);
      const message = err instanceof Error ? err.message : 'Gagal menjalankan pencarian semantik.';
      res.status(500).json({ error: message });
    }
  });

  // Ensure unknown /api/* routes and uncaught Express errors always respond with JSON
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.path.startsWith('/api')) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan pada server API.';
      res.status(500).json({ error: msg });
      return;
    }
    next(err);
  });

  return app;
}

async function startServer() {
  await ensureStoreReady();
  await ensureRecurringInvoicesSyncedOnce();

  const app = createApiApp({ isServerless: false });

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'siak-disable-hmr-websocket',
          enforce: 'post',
          transform(code, id) {
            const normalizedId = id.split('?')[0].replace(/\\/g, '/');
            if (normalizedId.endsWith('/vite/dist/client/client.mjs')) {
              const noopSocket =
                '({ url: typeof location !== "undefined" ? location.href : "http://localhost:3000/", readyState: 1, OPEN: 1, CLOSED: 3, addEventListener: () => {}, removeEventListener: () => {}, send: () => {}, close: () => {} })';
              return code
                .replace(
                  /createConnection:\s*\(\)\s*=>\s*new WebSocket\([^)]*\)/g,
                  `createConnection: () => ${noopSocket}`
                )
                .replace(
                  /new WebSocket\(socketUrl,\s*"vite-ping"\)/g,
                  noopSocket
                );
            }
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
    app.get('*', (_req, res) => {
      res.sendFile('index.html', { root: 'dist' });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SIAK AL IKHLASH server running on http://0.0.0.0:${PORT}`);
  });
}

if (!isServerlessRuntime()) {
  const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
  const metaUrl = typeof import.meta !== 'undefined' ? import.meta.url : '';
  const currentFilePath = metaUrl ? fileURLToPath(metaUrl) : '';
  const isDirectExecution =
    Boolean(entryPath && currentFilePath) && entryPath === path.resolve(currentFilePath);

  if (isDirectExecution) {
    startServer();
  }
}
