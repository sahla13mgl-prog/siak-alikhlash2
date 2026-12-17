export interface GoogleContactPerson {
  resourceName: string;
  displayName: string;
  phone: string;
  email: string;
}

export interface GoogleDriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export async function fetchGoogleContacts(accessToken: string): Promise<GoogleContactPerson[]> {
  const res = await fetch(
    'https://people.googleapis.com/v1/people/me/connections?personFields=names,phoneNumbers,emailAddresses&pageSize=50',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || 'Gagal membaca Google Contacts.');
  }
  const data = (await res.json()) as {
    connections?: Array<{
      resourceName: string;
      names?: Array<{ displayName?: string }>;
      phoneNumbers?: Array<{ value?: string }>;
      emailAddresses?: Array<{ value?: string }>;
    }>;
  };
  return (data.connections || []).map((c) => ({
    resourceName: c.resourceName,
    displayName: c.names?.[0]?.displayName || 'Tanpa Nama',
    phone: c.phoneNumbers?.[0]?.value || '',
    email: c.emailAddresses?.[0]?.value || '',
  }));
}

export async function exportReportToGoogleSheets(
  accessToken: string,
  title: string,
  headers: string[],
  rows: (string | number)[][]
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title },
      sheets: [{ properties: { title: 'Laporan Keuangan' } }],
    }),
  });
  if (!createRes.ok) {
    const err = await createRes.json().catch(() => ({}));
    throw new Error(err.error?.message || 'Gagal membuat Google Spreadsheet.');
  }
  const created = (await createRes.json()) as {
    spreadsheetId: string;
    spreadsheetUrl: string;
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const sheetTitle = created.sheets?.[0]?.properties?.title || 'Laporan Keuangan';
  const values = [headers, ...rows];

  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(created.spreadsheetId)}/values/${encodeURIComponent(sheetTitle)}!A1:append?valueInputOption=USER_ENTERED`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values }),
    }
  );
  if (!updateRes.ok) {
    const err = await updateRes.json().catch(() => ({}));
    throw new Error(err.error?.message || 'Spreadsheet terbuat tetapi gagal mengisi data.');
  }

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl: created.spreadsheetUrl,
  };
}

export async function exportReportToGoogleDocs(
  accessToken: string,
  title: string,
  contentText: string
): Promise<{ documentId: string; documentUrl: string }> {
  const createRes = await fetch('https://docs.googleapis.com/v1/documents', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title }),
  });
  if (!createRes.ok) {
    const err = await createRes.json().catch(() => ({}));
    throw new Error(err.error?.message || 'Gagal membuat Google Docs.');
  }
  const docObj = (await createRes.json()) as { documentId: string };

  const batchRes = await fetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(docObj.documentId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            insertText: {
              location: { index: 1 },
              text: contentText,
            },
          },
        ],
      }),
    }
  );

  if (!batchRes.ok) {
    const err = await batchRes.json().catch(() => ({}));
    throw new Error(err.error?.message || 'Dokumen terbuat tetapi gagal menulis isi laporan.');
  }

  return {
    documentId: docObj.documentId,
    documentUrl: `https://docs.google.com/document/d/${docObj.documentId}/edit`,
  };
}

export async function listDriveBackups(accessToken: string): Promise<GoogleDriveFileItem[]> {
  const q = encodeURIComponent("trashed = false and (name contains 'SIAK' or mimeType = 'application/json' or mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'application/vnd.google-apps.document')");
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=15&fields=files(id,name,mimeType,modifiedTime,webViewLink)&orderBy=modifiedTime desc`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || 'Gagal membaca daftar berkas Google Drive.');
  }
  const data = (await res.json()) as { files?: GoogleDriveFileItem[] };
  return data.files || [];
}

export async function uploadBackupToGoogleDrive(
  accessToken: string,
  fileName: string,
  jsonData: string
): Promise<GoogleDriveFileItem> {
  const metadata = {
    name: fileName,
    mimeType: 'application/json',
  };
  const boundary = '-------siak_al_ikhlash_boundary';
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
    `${jsonData}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || 'Gagal mengunggah cadangan ke Google Drive.');
  }
  return (await res.json()) as GoogleDriveFileItem;
}
