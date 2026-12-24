# Flutter (Restaurant app): KOT print on 58mm and 80mm thermal printers

KOT = Kitchen Order Ticket. It has the dishes, quantities and notes; the customer's name and the rider's pickup OTP; no prices, phone or address.
The server formats the ticket, so the app only sends the lines to the printer.

## API
`POST https://sooperbuddy.in/api/v1/food/restaurant/orders/{orderIdOrMongoId}/kot`
Body: `{ "width": 58 }` (`58` or `80`, default `80`)

Every call **records a print**: from the second time the slip says `*** REPRINT n ***` and `reprint` is `true`.
So call it only when you are really printing, and keep the returned lines if you need to retry a failed printer.

Header: `Authorization: Bearer <restaurant access token>`

```json
{ "success": true, "data": { "kot": {
  "orderId": "FOD-123", "width": 58, "columns": 24, "itemCount": 6, "reprint": false,
  "lines": [ { "text": "   SOOPERBUDDY ORDER", "style": "bold" },
             { "text": "========================", "style": "normal" } ],
  "text": "the same lines joined with \n"
} } }
```
Errors: `403` not this restaurant's order (or rider not yet confirmed), `404` order not found. Show `message`.

For a multi-restaurant order each restaurant gets only its own dishes. A cancelled order prints "DO NOT COOK".

## Slip layout

The server sends it ready made; print `lines` in order (empty strings are blank lines, keep them) and
add no title, OTP or QR of your own.

```
   SOOPERBUDDY ORDER
========================
 Order ID: SB9484985863
17 Dec 2026 at 02:38 PM

Name: Praneeti

Total Items: 1
------------------------
1 x Rasgulla Tin
------------------------
Notes: less sweet
Cutlery: YES
------------------------

    PICKUP OTP: 4821

  Share OTP with Rider
    to verify pickup
```

- `PICKUP OTP` is the code the rider types to confirm pickup. The server creates it on the first KOT
  print if "Ready" has not been pressed yet, so refresh the order after printing; the order screen
  shows the same code.
- A self-pickup order prints `SELF PICKUP` / `Ask customer for the code` and no OTP.
- A cancelled order prints no OTP.
- Rider app: show the pickup OTP box whenever the pickup has `hasPickupOtp: true`, and re-fetch the
  order before the pickup screen.

No QR code and no logo image.

**No blank space at the top:** start with `gen.reset()` and the first line. Do not send `feed`, empty
lines or a fixed page height before the ticket. Feed only after the last line, then cut. If you print
it as an image, make the image exactly as tall as the text.

## Printing
Lines are at most **24 characters (58mm) / 36 (80mm)** (was 32/48) so the text can be big and dark.
Print only the lines with `style == "bold"` emphasised (`ESC E 1`); print `normal` lines with emphasis off (`ESC E 0`), so the
ticket is clear and not smeared. Keep normal height; use double-strike (`ESC G 1`) only if a printer is really faint.
If you draw the ticket as an image, use a regular weight (~24 px) for normal lines and bold (~26 px) for bold lines.
Packages: `print_bluetooth_thermal` (or your printer's SDK) + `esc_pos_utils_plus`.

```dart
Future<void> printKot(String orderId, int width) async { // width: 58 or 80, saved in settings
  final res = await dio.post('/food/restaurant/orders/$orderId/kot', data: {'width': width});
  final lines = res.data['data']['kot']['lines'] as List;

  final profile = await CapabilityProfile.load();
  final gen = Generator(width == 58 ? PaperSize.mm58 : PaperSize.mm80, profile);
  final bytes = <int>[...gen.reset()];
  for (final l in lines) {
    // lines are already wrapped and centred for this paper: print them left aligned, as they are
    // Big dark text: every line double HEIGHT and bold (width stays normal, so no line wraps).
    bytes.addAll(gen.text(_latin(l['text']),
        styles: const PosStyles(bold: true, height: PosTextSize.size2, width: PosTextSize.size1)));
  }
  bytes.addAll([...gen.feed(2), ...gen.cut()]);
  await PrintBluetoothThermal.writeBytes(bytes);
}

// ESC/POS text is Latin-1 only; replace anything else so printing never throws.
String _latin(String s) => String.fromCharCodes(s.runes.map((c) => c < 256 ? c : 63));
```

**Hindi dish names:** ESC/POS text mode cannot print Devanagari (it shows `?`). If menus are in Hindi,
render the lines to an image (Canvas, width 384 px for 58mm, 576 px for 80mm) and print it with `gen.imageRaster`.

## UI
- A "KOT" button on every order card (Preparing, Ready, History) and on the order detail screen.
- A settings option "KOT paper size: 58 mm / 80 mm", saved on the device.
- Disable the button while printing; if no printer is paired, open the printer picker.
