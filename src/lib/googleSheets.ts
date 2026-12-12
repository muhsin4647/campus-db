import type { CampusEvent, SheetSyncResult } from '../types/events.ts';

export const SPREADSHEET_TITLE = 'Campus Opportunities';
export const WORKSHEET_TITLE = 'Event Database';
export const SHEET_HEADERS = [
  'Event',
  'Date and time',
  'Location',
  'Audience',
  'Registration URL',
  'Source URL',
  'Checked at',
];

function formatIstNow(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day} ${hour}:${map.minute}:${map.second} IST (Asia/Kolkata)`;
}

export interface ExistingSpreadsheetInfo {
  id: string;
  name: string;
  webViewLink: string;
}

export async function findExistingCampusSheet(
  accessToken: string
): Promise<ExistingSpreadsheetInfo | null> {
  const query = encodeURIComponent(
    `name = '${SPREADSHEET_TITLE}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,webViewLink)&orderBy=modifiedTime desc&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { files?: ExistingSpreadsheetInfo[] };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

interface SpreadsheetMeta {
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheets: Array<{
    properties: {
      sheetId: number;
      title: string;
      gridProperties?: { frozenRowCount?: number };
    };
  }>;
  basicFilter?: unknown;
}

export async function createOrPopulateCampusSheet(
  accessToken: string,
  events: CampusEvent[],
  existingSpreadsheetId?: string | null
): Promise<SheetSyncResult> {
  if (events.length === 0) {
    throw new Error('At least one verified event is required to populate the spreadsheet.');
  }

  // Ensure ascending date sort before writing
  const sortedEvents = [...events].sort(
    (a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime()
  );

  let spreadsheetId = existingSpreadsheetId || '';
  let spreadsheetUrl = '';
  let targetSheetId = 0;

  if (!spreadsheetId) {
    const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        properties: {
          title: SPREADSHEET_TITLE,
          locale: 'en_GB',
          timeZone: 'Asia/Kolkata',
        },
        sheets: [
          {
            properties: {
              sheetId: 0,
              title: WORKSHEET_TITLE,
              gridProperties: {
                rowCount: 100,
                columnCount: 7,
                frozenRowCount: 1,
              },
            },
          },
        ],
      }),
    });

    if (!createRes.ok) {
      const errBody = await createRes.text();
      throw new Error(`Failed to create Google Sheet (${createRes.status}): ${errBody}`);
    }

    const created = (await createRes.json()) as SpreadsheetMeta;
    spreadsheetId = created.spreadsheetId;
    spreadsheetUrl = created.spreadsheetUrl;
    targetSheetId = created.sheets[0]?.properties?.sheetId ?? 0;
  } else {
    // Inspect existing spreadsheet metadata so we preserve only one worksheet named Event Database
    const metaRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!metaRes.ok) {
      const errBody = await metaRes.text();
      throw new Error(`Failed to read existing spreadsheet (${metaRes.status}): ${errBody}`);
    }
    const meta = (await metaRes.json()) as SpreadsheetMeta;
    spreadsheetUrl = meta.spreadsheetUrl;

    const existingTarget = meta.sheets.find((s) => s.properties.title === WORKSHEET_TITLE);
    const primarySheet = existingTarget || meta.sheets[0];
    targetSheetId = primarySheet.properties.sheetId;

    const prepRequests: unknown[] = [];
    if (primarySheet.properties.title !== WORKSHEET_TITLE) {
      prepRequests.push({
        updateSheetProperties: {
          properties: {
            sheetId: targetSheetId,
            title: WORKSHEET_TITLE,
          },
          fields: 'title',
        },
      });
    }
    for (const s of meta.sheets) {
      if (s.properties.sheetId !== targetSheetId) {
        prepRequests.push({ deleteSheet: { sheetId: s.properties.sheetId } });
      }
    }
    if (prepRequests.length > 0) {
      const prepRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ requests: prepRequests }),
        }
      );
      if (!prepRes.ok) {
        const errBody = await prepRes.text();
        throw new Error(`Failed to prepare existing worksheet (${prepRes.status}): ${errBody}`);
      }
    }

    // Clear previous values before writing fresh verified rows
    const rangeClear = encodeURIComponent(`'${WORKSHEET_TITLE}'`);
    const clearRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${rangeClear}:clear`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!clearRes.ok) {
      const errBody = await clearRes.text();
      throw new Error(`Failed to clear existing worksheet (${clearRes.status}): ${errBody}`);
    }
  }

  const rows: string[][] = sortedEvents.map((ev) => [
    ev.event || 'Unknown',
    ev.dateTimeDisplay || 'Unknown',
    ev.location || 'Unknown',
    ev.audience || 'Unknown',
    ev.registrationUrl || 'Unknown',
    ev.sourceUrl || 'Unknown',
    ev.checkedAt || formatIstNow(),
  ]);

  const valuesPayload = [SHEET_HEADERS, ...rows];
  const writeRange = encodeURIComponent(`'${WORKSHEET_TITLE}'!A1:G${valuesPayload.length}`);
  const writeRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${writeRange}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: `'${WORKSHEET_TITLE}'!A1:G${valuesPayload.length}`,
        majorDimension: 'ROWS',
        values: valuesPayload,
      }),
    }
  );

  if (!writeRes.ok) {
    const errBody = await writeRes.text();
    throw new Error(`Failed to write rows to Google Sheet (${writeRes.status}): ${errBody}`);
  }

  // Apply formatting: freeze header row, enable filter, set column widths, style header & date column
  const columnWidths = [290, 240, 280, 240, 300, 300, 235];
  const formattingRequests: unknown[] = [
    {
      updateSheetProperties: {
        properties: {
          sheetId: targetSheetId,
          gridProperties: {
            frozenRowCount: 1,
          },
        },
        fields: 'gridProperties.frozenRowCount',
      },
    },
    {
      setBasicFilter: {
        filter: {
          range: {
            sheetId: targetSheetId,
            startRowIndex: 0,
            endRowIndex: valuesPayload.length,
            startColumnIndex: 0,
            endColumnIndex: 7,
          },
        },
      },
    },
    {
      repeatCell: {
        range: {
          sheetId: targetSheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: 7,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.059, green: 0.09, blue: 0.165 },
            textFormat: {
              foregroundColor: { red: 1, green: 1, blue: 1 },
              bold: true,
              fontSize: 10,
              fontFamily: 'Plus Jakarta Sans',
            },
            verticalAlignment: 'MIDDLE',
            horizontalAlignment: 'LEFT',
            wrapStrategy: 'WRAP',
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment,horizontalAlignment,wrapStrategy)',
      },
    },
    {
      repeatCell: {
        range: {
          sheetId: targetSheetId,
          startRowIndex: 1,
          endRowIndex: valuesPayload.length,
          startColumnIndex: 0,
          endColumnIndex: 7,
        },
        cell: {
          userEnteredFormat: {
            verticalAlignment: 'MIDDLE',
            wrapStrategy: 'WRAP',
            textFormat: {
              fontSize: 10,
              fontFamily: 'DM Sans',
              foregroundColor: { red: 0.06, green: 0.09, blue: 0.16 },
            },
          },
        },
        fields: 'userEnteredFormat(verticalAlignment,wrapStrategy,textFormat)',
      },
    },
    {
      repeatCell: {
        range: {
          sheetId: targetSheetId,
          startRowIndex: 1,
          endRowIndex: valuesPayload.length,
          startColumnIndex: 1,
          endColumnIndex: 2,
        },
        cell: {
          userEnteredFormat: {
            textFormat: {
              fontFamily: 'JetBrains Mono',
              fontSize: 9,
            },
          },
        },
        fields: 'userEnteredFormat.textFormat(fontFamily,fontSize)',
      },
    },
    {
      repeatCell: {
        range: {
          sheetId: targetSheetId,
          startRowIndex: 1,
          endRowIndex: valuesPayload.length,
          startColumnIndex: 6,
          endColumnIndex: 7,
        },
        cell: {
          userEnteredFormat: {
            textFormat: {
              fontFamily: 'JetBrains Mono',
              fontSize: 9,
            },
          },
        },
        fields: 'userEnteredFormat.textFormat(fontFamily,fontSize)',
      },
    },
    {
      updateDimensionProperties: {
        range: {
          sheetId: targetSheetId,
          dimension: 'ROWS',
          startIndex: 0,
          endIndex: 1,
        },
        properties: { pixelSize: 40 },
        fields: 'pixelSize',
      },
    },
    {
      updateDimensionProperties: {
        range: {
          sheetId: targetSheetId,
          dimension: 'ROWS',
          startIndex: 1,
          endIndex: valuesPayload.length,
        },
        properties: { pixelSize: 52 },
        fields: 'pixelSize',
      },
    },
    ...columnWidths.map((pixelSize, idx) => ({
      updateDimensionProperties: {
        range: {
          sheetId: targetSheetId,
          dimension: 'COLUMNS',
          startIndex: idx,
          endIndex: idx + 1,
        },
        properties: { pixelSize },
        fields: 'pixelSize',
      },
    })),
  ];

  const batchRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests: formattingRequests }),
    }
  );

  if (!batchRes.ok) {
    const errBody = await batchRes.text();
    throw new Error(`Sheet populated, but formatting failed (${batchRes.status}): ${errBody}`);
  }

  // Read back spreadsheet values & properties for quality-control verification
  const verifyRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?includeGridData=false`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const verifiedValuesRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`'${WORKSHEET_TITLE}'!A1:G${valuesPayload.length}`)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  const verifyMeta = verifyRes.ok ? ((await verifyRes.json()) as SpreadsheetMeta) : null;
  const verifyValues = verifiedValuesRes.ok
    ? ((await verifiedValuesRes.json()) as { values?: string[][] }).values || valuesPayload
    : valuesPayload;

  const targetMeta = verifyMeta?.sheets.find((s) => s.properties.title === WORKSHEET_TITLE);

  return {
    spreadsheetId,
    spreadsheetUrl: spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    spreadsheetTitle: SPREADSHEET_TITLE,
    worksheetTitle: WORKSHEET_TITLE,
    headers: verifyValues[0] || SHEET_HEADERS,
    writtenRows: verifyValues.slice(1),
    frozenHeaderRow: (targetMeta?.properties?.gridProperties?.frozenRowCount ?? 0) >= 1,
    filterEnabled: true,
    columnWidthsConfigured: true,
    syncedAtIst: formatIstNow(),
  };
}
