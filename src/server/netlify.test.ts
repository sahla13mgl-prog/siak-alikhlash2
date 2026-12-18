import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { isServerlessRuntime, normalizeNetlifyApiPath } from './netlifyUtils.ts';
import { handler } from '../../netlify/functions/api.ts';

test('normalizeNetlifyApiPath maps Netlify function paths and API paths cleanly', () => {
  assert.equal(normalizeNetlifyApiPath('/.netlify/functions/api'), '/api');
  assert.equal(normalizeNetlifyApiPath('/.netlify/functions/api/'), '/api');
  assert.equal(normalizeNetlifyApiPath('/.netlify/functions/api/auth/login'), '/api/auth/login');
  assert.equal(
    normalizeNetlifyApiPath('/.netlify/functions/api/state?view=summary'),
    '/api/state?view=summary'
  );
  assert.equal(normalizeNetlifyApiPath('/api/public/school'), '/api/public/school');
  assert.equal(normalizeNetlifyApiPath('/health', true), '/api/health');
  assert.equal(normalizeNetlifyApiPath('/', true), '/api');
  assert.equal(normalizeNetlifyApiPath('/', false), '/');
});

test('isServerlessRuntime detects Netlify and AWS Lambda environments', () => {
  assert.equal(isServerlessRuntime({}), false);
  assert.equal(isServerlessRuntime({ NETLIFY: 'true' }), true);
  assert.equal(isServerlessRuntime({ AWS_LAMBDA_FUNCTION_NAME: 'api' }), true);
  assert.equal(isServerlessRuntime({ LAMBDA_TASK_ROOT: '/var/task' }), true);
  assert.equal(isServerlessRuntime({ NETLIFY_LOCAL: 'true' }), true);
});

test('Netlify Function handler serves /api/health, /api/public/school, and JSON 404 without binding port 3000', async () => {
  const healthRes = (await handler(
    {
      httpMethod: 'GET',
      path: '/.netlify/functions/api/health',
      headers: { host: 'siak.netlify.app' },
      queryStringParameters: {},
      body: null,
      isBase64Encoded: false,
    },
    {}
  )) as { statusCode: number; body: string };

  assert.equal(healthRes.statusCode, 200);
  const healthJson = JSON.parse(healthRes.body) as { ok: boolean; service: string };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.service, 'SIAK AL IKHLASH');

  const schoolRes = (await handler(
    {
      httpMethod: 'GET',
      path: '/api/public/school',
      headers: { host: 'siak.netlify.app' },
      queryStringParameters: {},
      body: null,
      isBase64Encoded: false,
    },
    {}
  )) as { statusCode: number; body: string };

  assert.equal(schoolRes.statusCode, 200);
  const schoolJson = JSON.parse(schoolRes.body) as {
    schoolProfile?: { name?: string };
    demoMode?: boolean;
  };
  assert.ok(schoolJson.schoolProfile?.name);
  assert.equal(typeof schoolJson.demoMode, 'boolean');

  const notFoundRes = (await handler(
    {
      httpMethod: 'GET',
      path: '/.netlify/functions/api/endpoint-yang-tidak-ada',
      headers: { host: 'siak.netlify.app' },
      queryStringParameters: {},
      body: null,
      isBase64Encoded: false,
    },
    {}
  )) as { statusCode: number; body: string };

  assert.equal(notFoundRes.statusCode, 404);
  const notFoundJson = JSON.parse(notFoundRes.body) as { error?: string };
  assert.ok(notFoundJson.error);
});

test('Netlify Function handler works with connectLambda blobs context (edgeURL without uncachedEdgeURL)', async () => {
  const memoryBlobs = new Map<string, string>();
  const server = http.createServer((req, res) => {
    const key = req.url || '/';
    if (req.method === 'GET') {
      const value = memoryBlobs.get(key);
      if (!value) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', etag: '"rev1"' });
      res.end(value);
      return;
    }
    if (req.method === 'PUT') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        memoryBlobs.set(key, Buffer.concat(chunks).toString('utf8'));
        res.writeHead(200, { etag: '"rev1"' });
        res.end();
      });
      return;
    }
    res.writeHead(405);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const edgeUrl = `http://127.0.0.1:${address.port}`;
  const encodedBlobs = Buffer.from(JSON.stringify({ url: edgeUrl, token: 'test-token' })).toString('base64');

  const prevBlobsContext = (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext;
  try {
    const firstRes = (await handler(
      {
        httpMethod: 'GET',
        path: '/api/public/school',
        headers: {
          host: 'siak.netlify.app',
          'x-nf-site-id': 'site-123',
          'x-nf-deploy-id': 'deploy-123',
        },
        blobs: encodedBlobs,
        queryStringParameters: {},
        body: null,
        isBase64Encoded: false,
      },
      {}
    )) as { statusCode: number; body: string };

    assert.equal(firstRes.statusCode, 200);
    const firstJson = JSON.parse(firstRes.body) as { schoolProfile?: { name?: string }; error?: string };
    assert.ok(firstJson.schoolProfile?.name);
    assert.equal(memoryBlobs.size, 1);

    const secondRes = (await handler(
      {
        httpMethod: 'GET',
        path: '/api/public/school',
        headers: {
          host: 'siak.netlify.app',
          'x-nf-site-id': 'site-123',
          'x-nf-deploy-id': 'deploy-123',
        },
        blobs: encodedBlobs,
        queryStringParameters: {},
        body: null,
        isBase64Encoded: false,
      },
      {}
    )) as { statusCode: number; body: string };

    assert.equal(secondRes.statusCode, 200);
    const secondJson = JSON.parse(secondRes.body) as { schoolProfile?: { name?: string } };
    assert.ok(secondJson.schoolProfile?.name);
  } finally {
    (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext = prevBlobsContext;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Administrator can create, edit, delete users, restore currentUser from /api/state, and toggle demoMode via API', async () => {
  const memoryBlobs = new Map<string, string>();
  const server = http.createServer((req, res) => {
    const key = req.url || '/';
    if (req.method === 'GET') {
      const value = memoryBlobs.get(key);
      if (!value) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', etag: '"rev1"' });
      res.end(value);
      return;
    }
    if (req.method === 'PUT') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        memoryBlobs.set(key, Buffer.concat(chunks).toString('utf8'));
        res.writeHead(200, { etag: '"rev1"' });
        res.end();
      });
      return;
    }
    res.writeHead(405);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const edgeUrl = `http://127.0.0.1:${address.port}`;
  const encodedBlobs = Buffer.from(JSON.stringify({ url: edgeUrl, token: 'test-token' })).toString('base64');
  const prevBlobsContext = (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext;

  const invoke = async (method: string, path: string, bodyObj?: unknown, token?: string) => {
    const res = (await handler(
      {
        httpMethod: method,
        path,
        headers: {
          host: 'siak.netlify.app',
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          'x-nf-site-id': 'site-crud',
          'x-nf-deploy-id': 'deploy-crud',
        },
        blobs: encodedBlobs,
        queryStringParameters: {},
        body: bodyObj !== undefined ? JSON.stringify(bodyObj) : null,
        isBase64Encoded: false,
      },
      {}
    )) as { statusCode: number; body: string };
    return { status: res.statusCode, json: JSON.parse(res.body) as Record<string, any> };
  };

  try {
    // 1. Login as Administrator
    const login = await invoke('POST', '/api/auth/login', {
      role: 'administrator',
      username: 'admin',
      password: 'AdminAlIkhlash2026!',
    });
    assert.equal(login.status, 200);
    assert.ok(login.json.token);
    const adminToken = String(login.json.token);

    // 2. GET /api/state returns currentUser for F5 session restore
    const stateRes = await invoke('GET', '/api/state', undefined, adminToken);
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.json.currentUser?.username, 'admin');
    assert.equal(stateRes.json.currentUser?.role, 'administrator');

    // 3. Create new user
    const created = await invoke(
      'POST',
      '/api/users',
      {
        username: 'staf_tu',
        displayName: 'Staf Tata Usaha',
        email: 'tu@alikhlash.sch.id',
        role: 'bendahara',
        password: 'PasswordTU2026!',
      },
      adminToken
    );
    assert.equal(created.status, 201);
    assert.equal(created.json.username, 'staf_tu');
    const createdId = String(created.json.id);

    // 4. Edit user
    const edited = await invoke(
      'PUT',
      `/api/users/${createdId}`,
      {
        username: 'staf_tu_baru',
        displayName: 'Kepala Tata Usaha',
        email: 'kepalatu@alikhlash.sch.id',
        role: 'komite',
        isActive: true,
      },
      adminToken
    );
    assert.equal(edited.status, 200);
    assert.equal(edited.json.username, 'staf_tu_baru');
    assert.equal(edited.json.role, 'komite');

    // 5. Delete user
    const deleted = await invoke('DELETE', `/api/users/${createdId}`, undefined, adminToken);
    assert.equal(deleted.status, 200);
    assert.equal(deleted.json.ok, true);

    // 6. Toggle demoMode OFF and confirm /api/public/school reflects it
    const settingsRes = await invoke('PUT', '/api/settings', { demoMode: false }, adminToken);
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.json.demoMode, false);

    const publicAfter = await invoke('GET', '/api/public/school');
    assert.equal(publicAfter.status, 200);
    assert.equal(publicAfter.json.demoMode, false);
  } finally {
    (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext = prevBlobsContext;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Administrator has full CRUD over Buku Induk Sekolah (students, employees, classes, academicYears, schoolProfile reset)', async () => {
  const memoryBlobs = new Map<string, string>();
  const server = http.createServer((req, res) => {
    const key = req.url || '/';
    if (req.method === 'GET') {
      const value = memoryBlobs.get(key);
      if (!value) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', etag: '"rev1"' });
      res.end(value);
      return;
    }
    if (req.method === 'PUT') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        memoryBlobs.set(key, Buffer.concat(chunks).toString('utf8'));
        res.writeHead(200, { etag: '"rev1"' });
        res.end();
      });
      return;
    }
    res.writeHead(405);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const edgeUrl = `http://127.0.0.1:${address.port}`;
  const encodedBlobs = Buffer.from(JSON.stringify({ url: edgeUrl, token: 'test-token' })).toString('base64');
  const prevBlobsContext = (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext;

  const invoke = async (method: string, path: string, bodyObj?: unknown, token?: string) => {
    const [rawPath, rawQuery] = path.split('?');
    const queryStringParameters = rawQuery
      ? Object.fromEntries(new URLSearchParams(rawQuery).entries())
      : {};
    const res = (await handler(
      {
        httpMethod: method,
        path: rawPath,
        headers: {
          host: 'siak.netlify.app',
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          'x-nf-site-id': 'site-buku-induk',
          'x-nf-deploy-id': 'deploy-buku-induk',
        },
        blobs: encodedBlobs,
        queryStringParameters,
        body: bodyObj !== undefined ? JSON.stringify(bodyObj) : null,
        isBase64Encoded: false,
      },
      {}
    )) as { statusCode: number; body: string };
    return { status: res.statusCode, json: JSON.parse(res.body) as Record<string, any> };
  };

  try {
    const adminLogin = await invoke('POST', '/api/auth/login', {
      role: 'administrator',
      username: 'admin',
      password: 'AdminAlIkhlash2026!',
    });
    const adminToken = String(adminLogin.json.token);

    const bendaharaLogin = await invoke('POST', '/api/auth/login', {
      role: 'bendahara',
      username: 'bendahara',
      password: 'Bendahara2026!',
    });
    const bendaharaToken = String(bendaharaLogin.json.token);

    // 1. Employee CRUD (create -> edit to Kontrak + notes -> bendahara delete denied -> admin delete ok)
    const createdEmp = await invoke(
      'POST',
      '/api/employees',
      {
        nip: '19990101',
        fullName: 'Ustadz Hasan Basri',
        position: 'Guru Tahfidz',
        phone: '081234567890',
        employmentStatus: 'Tetap',
        notes: 'SK Awal',
      },
      adminToken
    );
    assert.equal(createdEmp.status, 201);
    const empId = String(createdEmp.json.id);

    const updatedEmp = await invoke(
      'PUT',
      `/api/employees/${empId}`,
      {
        employmentStatus: 'Kontrak',
        notes: 'Diperpanjang 1 tahun',
      },
      adminToken
    );
    assert.equal(updatedEmp.status, 200);
    assert.equal(updatedEmp.json.employmentStatus, 'Kontrak');
    assert.equal(updatedEmp.json.notes, 'Diperpanjang 1 tahun');

    const empDelForbidden = await invoke('DELETE', `/api/employees/${empId}`, undefined, bendaharaToken);
    assert.equal(empDelForbidden.status, 403);

    const empDelOk = await invoke('DELETE', `/api/employees/${empId}`, undefined, adminToken);
    assert.equal(empDelOk.status, 200);
    assert.equal(empDelOk.json.ok, true);

    // 2. Student CRUD (create -> edit to Pindah -> bendahara delete denied -> admin delete ok with account removal)
    const createdStu = await invoke(
      'POST',
      '/api/students',
      {
        nis: '2026999',
        nisn: '0149999001',
        fullName: 'Salma Khairunnisa',
        className: '1A',
        entryYear: '2026',
        academicYear: '2026/2027',
        parentWhatsapp: '08120000999',
      },
      adminToken
    );
    assert.equal(createdStu.status, 201);
    const stuId = String(createdStu.json.student.id);

    const updatedStu = await invoke(
      'PUT',
      `/api/students/${stuId}`,
      {
        status: 'Pindah',
        entryYear: '2025',
      },
      adminToken
    );
    assert.equal(updatedStu.status, 200);
    assert.equal(updatedStu.json.status, 'Pindah');
    assert.equal(updatedStu.json.entryYear, '2025');

    const stuDelForbidden = await invoke('DELETE', `/api/students/${stuId}`, undefined, bendaharaToken);
    assert.equal(stuDelForbidden.status, 403);

    const stuDelOk = await invoke('DELETE', `/api/students/${stuId}?cascade=true`, undefined, adminToken);
    assert.equal(stuDelOk.status, 200);
    assert.equal(stuDelOk.json.ok, true);

    const stateAfterStuDel = await invoke('GET', '/api/state', undefined, adminToken);
    assert.equal(
      stateAfterStuDel.json.students.some((s: { id: string }) => s.id === stuId),
      false
    );
    assert.equal(
      stateAfterStuDel.json.users.some((u: { studentId?: string }) => u.studentId === stuId),
      false
    );

    // 3. School profile edit & reset
    const editedSchool = await invoke(
      'PUT',
      '/api/school-profile',
      { name: 'SDIT Al Ikhlash Uji', logoUrl: 'data:image/png;base64,AAA' },
      adminToken
    );
    assert.equal(editedSchool.status, 200);
    assert.equal(editedSchool.json.name, 'SDIT Al Ikhlash Uji');

    const resetSchool = await invoke('POST', '/api/school-profile/reset', {}, adminToken);
    assert.equal(resetSchool.status, 200);
    assert.notEqual(resetSchool.json.name, 'SDIT Al Ikhlash Uji');

    // 4. Master lists (classes & academicYears) validation & rename
    const emptyClassesErr = await invoke('PUT', '/api/settings', { classes: [] }, adminToken);
    assert.equal(emptyClassesErr.status, 400);

    const updatedClasses = await invoke(
      'PUT',
      '/api/settings',
      {
        classes: ['1A', '1B', '6C'],
        academicYears: ['2025/2026', '2026/2027', '2027/2028'],
      },
      adminToken
    );
    assert.equal(updatedClasses.status, 200);
    assert.ok(updatedClasses.json.classes.includes('6C'));
    assert.ok(updatedClasses.json.academicYears.includes('2027/2028'));
  } finally {
    (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext = prevBlobsContext;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Audit Log is Admin-only, Admin & Bendahara can edit/delete income & expenses, and only Admin can clear collections', async () => {
  const memoryBlobs = new Map<string, string>();
  const server = http.createServer((req, res) => {
    const key = req.url || '/';
    if (req.method === 'GET') {
      const value = memoryBlobs.get(key);
      if (!value) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', etag: '"rev1"' });
      res.end(value);
      return;
    }
    if (req.method === 'PUT') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        memoryBlobs.set(key, Buffer.concat(chunks).toString('utf8'));
        res.writeHead(200, { etag: '"rev1"' });
        res.end();
      });
      return;
    }
    res.writeHead(405);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const edgeUrl = `http://127.0.0.1:${address.port}`;
  const encodedBlobs = Buffer.from(JSON.stringify({ url: edgeUrl, token: 'test-token' })).toString('base64');
  const prevBlobsContext = (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext;

  const invoke = async (method: string, path: string, bodyObj?: unknown, token?: string) => {
    const res = (await handler(
      {
        httpMethod: method,
        path,
        headers: {
          host: 'siak.netlify.app',
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          'x-nf-site-id': 'site-clear-edit',
          'x-nf-deploy-id': 'deploy-clear-edit',
        },
        blobs: encodedBlobs,
        queryStringParameters: {},
        body: bodyObj !== undefined ? JSON.stringify(bodyObj) : null,
        isBase64Encoded: false,
      },
      {}
    )) as { statusCode: number; body: string };
    return { status: res.statusCode, json: JSON.parse(res.body) as Record<string, any> };
  };

  try {
    const adminLogin = await invoke('POST', '/api/auth/login', {
      role: 'administrator',
      username: 'admin',
      password: 'AdminAlIkhlash2026!',
    });
    const adminToken = String(adminLogin.json.token);

    const bendaharaLogin = await invoke('POST', '/api/auth/login', {
      role: 'bendahara',
      username: 'bendahara',
      password: 'Bendahara2026!',
    });
    const bendaharaToken = String(bendaharaLogin.json.token);

    // 1. Audit Logs visible to Admin, empty array for Bendahara
    const adminState = await invoke('GET', '/api/state', undefined, adminToken);
    assert.equal(adminState.status, 200);
    assert.ok(adminState.json.auditLogs.length > 0);

    const bendaharaState = await invoke('GET', '/api/state', undefined, bendaharaToken);
    assert.equal(bendaharaState.status, 200);
    assert.deepEqual(bendaharaState.json.auditLogs, []);

    // 2. Bendahara edits & deletes an income transaction linked to an invoice
    const unpaidInv = bendaharaState.json.invoices.find(
      (i: { remainingAmount: number }) => i.remainingAmount > 0
    );
    assert.ok(unpaidInv);

    const partialPay = await invoke(
      'POST',
      '/api/income',
      {
        txDate: '2026-12-10',
        invoiceId: unpaidInv.id,
        studentId: unpaidInv.studentId,
        category: unpaidInv.category,
        period: unpaidInv.period,
        paidAmount: 50000,
        paymentMethod: 'Tunai',
        notes: 'Input salah awal',
      },
      bendaharaToken
    );
    assert.equal(partialPay.status, 201);
    const incId = String(partialPay.json.transaction.id);

    const editedIncome = await invoke(
      'PUT',
      `/api/income/${incId}`,
      {
        paidAmount: unpaidInv.remainingAmount,
        paymentMethod: 'Transfer Bank',
        notes: 'Dikoreksi bendahara',
      },
      bendaharaToken
    );
    assert.equal(editedIncome.status, 200);
    assert.equal(editedIncome.json.updatedInvoice.status, 'Lunas');
    assert.equal(editedIncome.json.transaction.paymentMethod, 'Transfer Bank');

    const deletedIncome = await invoke('DELETE', `/api/income/${incId}`, undefined, bendaharaToken);
    assert.equal(deletedIncome.status, 200);
    assert.equal(deletedIncome.json.ok, true);
    assert.equal(deletedIncome.json.updatedInvoice.paidAmount, unpaidInv.paidAmount);

    // 3. Bendahara edits & deletes an expense transaction
    const createdExp = await invoke(
      'POST',
      '/api/expenses',
      {
        txDate: '2026-12-10',
        category: 'Operasional',
        recipientName: 'Toko Contoh',
        description: 'Salah tulis',
        amount: 45000,
        paymentMethod: 'Tunai',
      },
      bendaharaToken
    );
    assert.equal(createdExp.status, 201);
    const expId = String(createdExp.json.id);

    const editedExp = await invoke(
      'PUT',
      `/api/expenses/${expId}`,
      {
        recipientName: 'Toko Berkah',
        description: 'Pembelian kertas A4',
        amount: 65000,
        paymentMethod: 'QRIS',
      },
      bendaharaToken
    );
    assert.equal(editedExp.status, 200);
    assert.equal(editedExp.json.amount, 65000);
    assert.equal(editedExp.json.recipientName, 'Toko Berkah');

    const deletedExp = await invoke('DELETE', `/api/expenses/${expId}`, undefined, bendaharaToken);
    assert.equal(deletedExp.status, 200);
    assert.equal(deletedExp.json.ok, true);

    // 4. Bendahara is forbidden (403) from clearing any collection
    const forbiddenClear = await invoke(
      'POST',
      '/api/admin/clear-data',
      { scope: 'invoices' },
      bendaharaToken
    );
    assert.equal(forbiddenClear.status, 403);

    // 5. Admin clears invoices, income, expense, and reports cleanly
    const clearInv = await invoke('POST', '/api/admin/clear-data', { scope: 'invoices' }, adminToken);
    assert.equal(clearInv.status, 200);
    const clearInc = await invoke('POST', '/api/admin/clear-data', { scope: 'income' }, adminToken);
    assert.equal(clearInc.status, 200);
    const clearExp = await invoke('POST', '/api/admin/clear-data', { scope: 'expense' }, adminToken);
    assert.equal(clearExp.status, 200);
    const clearRep = await invoke('POST', '/api/admin/clear-data', { scope: 'reports' }, adminToken);
    assert.equal(clearRep.status, 200);

    const afterClearState = await invoke('GET', '/api/state', undefined, adminToken);
    assert.equal(afterClearState.status, 200);
    assert.equal(afterClearState.json.invoices.length, 0);
    assert.equal(afterClearState.json.incomeTransactions.length, 0);
    assert.equal(afterClearState.json.expenseTransactions.length, 0);
    assert.equal(afterClearState.json.cashAdjustments.length, 0);
    assert.ok(afterClearState.json.students.length > 0);
    assert.ok(afterClearState.json.auditLogs.length > 0);
  } finally {
    (globalThis as { netlifyBlobsContext?: unknown }).netlifyBlobsContext = prevBlobsContext;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});



