import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { parseWorkbookRows } from '../src/modules/food/shared/bulkImport.service.js';

test('grey "EXAMPLE - " rows of the template are not imported, real rows are', async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Foods');
    sheet.addRow(['Restaurant ID', 'Food Name', 'Price']);
    sheet.addRow(['6b20e55aa73458bab82917f1', 'EXAMPLE - Paneer', 249]);
    sheet.addRow(['6b20e55aa73458bab82917f1', 'Example Cafe Special', 99]); // a real item that only starts with "Example"
    sheet.addRow(['6b20e55aa73458bab82917f1', 'Dal Fry', 120]);
    const rows = await parseWorkbookRows(Buffer.from(await wb.xlsx.writeBuffer()));
    assert.deepEqual(rows.map((r) => r.foodname), ['Example Cafe Special', 'Dal Fry']);
    assert.equal(rows[1].restaurantid, '6b20e55aa73458bab82917f1');
});
