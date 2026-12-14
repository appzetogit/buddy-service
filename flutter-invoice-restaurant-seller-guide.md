# Invoice download: Restaurant app and Seller app (Flutter)

The server makes the PDF. The app only downloads and opens it. Do not build the invoice in Flutter and do not calculate any amount.

## 1. APIs

Base URL: `https://sooperbuddy.in/api/v1`

| App | Request | Token |
|-----|---------|-------|
| Restaurant | `GET /food/restaurant/orders/{orderId}/invoice` | restaurant login token |
| Seller | `GET /seller/orders/{orderId}/invoice` | seller login token |

Header: `Authorization: Bearer <token>`

`{orderId}` can be the readable order id (the `orderId` field in your order list) or the Mongo `_id`.

Success: `200`, `Content-Type: application/pdf`, file name `Invoice-<orderId>.pdf`.

Errors come as JSON `{ "success": false, "message": "..." }`:

| Status | Meaning | Show the user |
|--------|---------|---------------|
| 401 | Token missing or expired | Your normal login flow |
| 403 | Restaurant only: not your order, or no delivery partner has accepted it yet | the server `message` |
| 404 | No invoice (order not found, not yet visible to the seller, or the restaurant was removed from the order) | "Invoice is not available for this order" |
| 500 | Server error | "Could not download, try again" |

## 2. What is on the PDF

Same design as the customer invoice, but only your part of the order:

- Your items, quantity, rate, GST % and packaging charges
- Coupon discount, only if it is funded by you
- "Your Order Value" and the amount in words
- "YOUR EARNINGS": item value, packaging, less platform commission, less your coupon, **net payout**
- Customer name and delivery address, payment mode and status

It does not show: delivery or platform fees, delivery partner details, the customer's phone number, or other restaurants' / sellers' items.

A cancelled order says "Order Value (Cancelled)" and has no earnings section.

## 3. Code

`pubspec.yaml` (use the latest versions; skip any you already have):

```yaml
dependencies:
  dio: ^5.4.0
  path_provider: ^2.1.2
  open_filex: ^4.4.0
```

`invoice_service.dart` (one file for both apps, only `path` differs):

```dart
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';

/// [dio] must already have baseUrl `https://sooperbuddy.in/api/v1/`
/// and send the Authorization header.
class InvoiceService {
  InvoiceService(this.dio);
  final Dio dio;

  // Restaurant app:
  static String restaurantPath(String orderId) => 'food/restaurant/orders/$orderId/invoice';
  // Seller app:
  static String sellerPath(String orderId) => 'seller/orders/$orderId/invoice';

  /// Downloads and opens the invoice. Returns null on success, else a message to show.
  Future<String?> download(String path, String orderId) async {
    try {
      final res = await dio.get<List<int>>(
        path,
        options: Options(responseType: ResponseType.bytes),
      );
      final dir = await getApplicationDocumentsDirectory();
      final safeId = orderId.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '_');
      final file = File('${dir.path}/Invoice-$safeId.pdf');
      await file.writeAsBytes(res.data!, flush: true);
      final opened = await OpenFilex.open(file.path);
      return opened.type == ResultType.done ? null : 'Saved, but no PDF viewer found';
    } on DioException catch (e) {
      return _message(e);
    } on FileSystemException {
      return 'Could not save the invoice';
    }
  }

  String _message(DioException e) {
    final data = e.response?.data;
    if (data is List<int>) {
      // The error body arrives as bytes because we asked for bytes.
      try {
        final body = jsonDecode(utf8.decode(data));
        if (body is Map && body['message'] != null) return body['message'].toString();
      } on FormatException {
        // not JSON
      }
    }
    return 'Could not download, try again';
  }
}
```

## 4. Button

Put a "Download Invoice" button on the order detail screen (and on order history rows if you like). Disable it while downloading.

```dart
bool _busy = false;

Future<void> _downloadInvoice() async {
  setState(() => _busy = true);
  final error = await InvoiceService(dio).download(
    InvoiceService.restaurantPath(order.orderId), // Seller app: sellerPath(order.orderId)
    order.orderId,
  );
  if (!mounted) return;
  setState(() => _busy = false);
  if (error != null) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error)));
  }
}

// in build():
OutlinedButton.icon(
  onPressed: _busy ? null : _downloadInvoice,
  icon: _busy
      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
      : const Icon(Icons.download),
  label: const Text('Download Invoice'),
)
```

No Android storage permission is needed: the file is saved in the app's own folder. To let the user send it elsewhere, the PDF viewer's share button is enough.

## 5. Test

1. Restaurant: open a delivered order, tap Download. Only your dishes and your payout should show.
2. Seller: same with a marketplace order.
3. Order with two restaurants: each one gets only its own items.
4. Cancelled order: "Order Value (Cancelled)", no earnings.
5. Turn internet off: a message shows and the app does not crash.
