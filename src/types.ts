export type UserRole = 'administrator' | 'bendahara' | 'siswa' | 'komite';

export type PaymentMethod = 'Tunai' | 'Transfer Bank' | 'QRIS' | 'Lainnya';

export type InvoiceStatus = 'Belum Dibayar' | 'Dibayar Sebagian' | 'Lunas' | 'Terlambat';

export type StudentStatus = 'Aktif' | 'Lulus' | 'Pindah' | 'Nonaktif';

export type EmploymentStatus = 'Tetap' | 'Kontrak' | 'Honorer' | 'Nonaktif';

export type AdjustmentType =
  | 'Saldo Awal'
  | 'Koreksi Kas'
  | 'Penambahan Saldo'
  | 'Pengurangan Saldo'
  | 'Kas Opname'
  | 'Penyesuaian Lainnya';

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  email?: string;
  role: UserRole;
  studentId?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface SchoolProfile {
  id: string;
  name: string;
  npsn: string;
  nss: string;
  address: string;
  village: string;
  district: string;
  city: string;
  province: string;
  postalCode: string;
  phone: string;
  email: string;
  principalName: string;
  treasurerName: string;
  activeAcademicYear: string;
  activeSemester: 'Ganjil' | 'Genap';
  logoUrl: string;
  letterheadUrl: string;
  updatedAt: string;
}

export interface Employee {
  id: string;
  nip: string;
  fullName: string;
  position: string;
  address: string;
  phone: string;
  employmentStatus: EmploymentStatus;
  notes: string;
  isActive: boolean;
  isDemo?: boolean;
  createdAt: string;
}

export interface Student {
  id: string;
  nis: string;
  nisn: string;
  fullName: string;
  gender: 'L' | 'P';
  birthPlaceDate: string;
  className: string;
  entryYear: string;
  academicYear: string;
  fatherName: string;
  motherName: string;
  guardianName: string;
  parentWhatsapp: string;
  address: string;
  status: StudentStatus;
  accountUsername: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  studentId: string;
  studentName: string;
  nisn: string;
  className: string;
  category: string;
  period: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate: string;
  status: InvoiceStatus;
  createdBy: string;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IncomeTransaction {
  id: string;
  txNumber: string;
  txDate: string;
  studentId?: string;
  studentName?: string;
  nisn?: string;
  className?: string;
  invoiceId?: string;
  category: string;
  period: string;
  billAmount: number;
  paidAmount: number;
  remainingAfter: number;
  paymentMethod: PaymentMethod;
  notes: string;
  officerName: string;
  officerId: string;
  status: 'Dibayar Sebagian' | 'Lunas' | 'Dibatalkan';
  receiptNumber: string;
  reversalReason?: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface ExpenseTransaction {
  id: string;
  txNumber: string;
  txDate: string;
  category: string;
  recipientName: string;
  description: string;
  amount: number;
  paymentMethod: PaymentMethod;
  fundingSource: string;
  proofImage?: string;
  officerName: string;
  officerId: string;
  notes: string;
  status: 'Sah' | 'Dibatalkan';
  reversalReason?: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface CashAdjustment {
  id: string;
  adjNumber: string;
  adjDate: string;
  type: AdjustmentType;
  signedAmount: number;
  reason: string;
  notes: string;
  officerId: string;
  officerName: string;
  approvedByAdmin: boolean;
  isDemo?: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  beforeValue?: string;
  afterValue?: string;
  createdAt: string;
}

export interface WhatsAppLog {
  id: string;
  studentId: string;
  studentName: string;
  phone: string;
  messageType: 'Tagihan' | 'Pengingat' | 'Tunggakan' | 'Bukti Pembayaran';
  channel: 'Click-to-Chat' | 'WhatsApp Cloud API';
  deliveryStatus: string;
  messagePreview: string;
  sentByName: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  targetRole: UserRole | 'all';
  targetUserId?: string;
  targetStudentId?: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface SystemSettings {
  academicYears: string[];
  classes: string[];
  incomeCategories: string[];
  expenseCategories: string[];
  txPrefixIncome: string;
  txPrefixExpense: string;
  txPrefixInvoice: string;
  txPrefixAdjustment: string;
  whatsappTemplateBilling: string;
  whatsappTemplateReminder: string;
  whatsappTemplateReceipt: string;
  whatsappCloudConfigured: boolean;
  whatsappBusinessNumber: string;
  whatsappWebhookVerifyToken: string;
  demoMode: boolean;
}

export type BillingTargetScope = 'single' | 'grade' | 'class' | 'all';

export interface RecurringBillingRule {
  id: string;
  category: 'SPP' | 'Daftar Ulang';
  frequency: 'monthly' | 'yearly';
  yearlyMode?: 'lump_sum' | 'monthly_installment';
  generateMode?: 'auto_monthly' | 'full_academic_year';
  scope: BillingTargetScope;
  studentId?: string;
  studentName?: string;
  gradeLevel?: string;
  className?: string;
  amount: number;
  dueDay: number;
  dueMonth?: number;
  startYearMonth: string;
  isActive: boolean;
  lastGeneratedPeriod?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppDatabaseState {
  schoolProfile: SchoolProfile;
  users: UserAccount[];
  employees: Employee[];
  students: Student[];
  invoices: Invoice[];
  recurringRules: RecurringBillingRule[];
  incomeTransactions: IncomeTransaction[];
  expenseTransactions: ExpenseTransaction[];
  cashAdjustments: CashAdjustment[];
  auditLogs: AuditLog[];
  whatsappLogs: WhatsAppLog[];
  notifications: NotificationItem[];
  settings: SystemSettings;
  currentUser?: UserAccount;
}
