# Flutter: bulk Excel upload with a real progress bar (restaurant app + seller app)

Only needed if the app has a bulk Excel upload screen. The old one-shot calls keep working, so
nothing breaks if you do not change the app, but the button then jumps to 100% and waits.

## What changed
Before: the request returned only when the whole import was finished. The bar reached 100% as soon
as the file was sent, then sat on "Processing" for a long time.

Now the server can import in the background and report how many rows it has done. The app shows
a bar that grows with the real work and reaches 100% only when the import is finished.

## Endpoints

| App | Start (existing) | Status (new) |
|---|---|---|
| Restaurant – foods | `POST /api/v1/food/restaurant/foods/bulk-upload` | `GET /api/v1/food/restaurant/foods/bulk-upload/{jobId}` |
| Seller – products | `POST /api/v1/seller/products/bulk-upload` | `GET /api/v1/seller/products/bulk-upload/{jobId}` |

(Admin panel endpoints exist too, same shape, only the web admin uses them.)

Same auth header as the existing calls. A job can only be read by the account that started it.

## Flow
1. Send the same multipart request as today (`file`, `images`, and for a preview `dryRun=true`)
   and add the form field **`async=true`**.
2. The response comes back right after the file is received (HTTP 202):
   ```json
   { "success": true, "data": { "jobId": "665f...", "total": 120 } }
   ```
   Validation errors (wrong template, empty sheet, wrong restaurant) still come back here as
   normal 4xx errors, before any job starts.
3. Poll the status endpoint every ~800 ms:
   ```json
   { "success": true, "data": { "state": "running", "processed": 37, "total": 120, "error": "", "result": null } }
   ```
   - `state`: `running` | `done` | `failed`
   - `done` -> `result` is exactly what the old one-shot response returned in `data`
     (`created`, `updated`, `failed`, `rows`, `newCategories`, `totalRows`) – reuse your existing
     result screen.
   - `failed` -> show `error`. (If the server restarted mid-import the job is marked `failed`;
     some rows may already be saved – the sheet can be uploaded again, existing items are updated,
     not duplicated.)
   - HTTP 404 -> the job is gone (older than 2 hours or not yours): stop polling.
4. Tolerate a few failed polls (bad network): retry, give up after ~5 in a row or ~30 minutes.

## Progress bar
- Sending the file (upload progress from the HTTP client): 0 - 15 %.
- Importing: `15 + 85 * processed / total` %.
- Never show 100 % while `state` is `running`; show 100 % / "Done" only on `done`.
- Disable the button while running; reset it on error.

## Pseudo-code (Dio)
```dart
final form = FormData.fromMap({'file': ..., 'images': [...], 'async': 'true'});
final start = await dio.post(url, data: form, onSendProgress: (sent, total) {
  setProgress((sent / total * 15).round());
});
final jobId = start.data['data']['jobId'];

while (true) {
  await Future.delayed(const Duration(milliseconds: 800));
  final s = (await dio.get('$url/$jobId')).data['data'];
  final pct = 15 + (85 * (s['processed'] as int) / ((s['total'] as int).clamp(1, 1 << 30))).round();
  setProgress(pct.clamp(0, 99));
  if (s['state'] == 'done') { showResult(s['result']); setProgress(100); break; }
  if (s['state'] == 'failed') { showError(s['error']); break; }
}
```

## Check
Upload a sheet with ~50 rows that have image links: the bar must move up step by step and show
"Done 100 %" only after the last row, with the same result table as before.
