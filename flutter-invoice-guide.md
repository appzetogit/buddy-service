# Flutter: invoice download (Food, Marketplace, Taxi) — final

**This file is for the customer app.** The restaurant and seller apps are in `flutter-invoice-restaurant-seller-guide.md`. The driver app needs no change.

The server builds the PDF. The app downloads and opens it, so **do not draw an invoice in Flutter**.
If the app already calls these URLs, it shows the new design with no release.

## What to do

1. Add an **Invoice** button on the food order, Marketplace order and ride detail screens.
2. Call the matching URL below with the customer's token.
3. Save the PDF and open it.
4. Remove any invoice the app builds itself, so web and app never differ.

## Endpoints

Header: `Authorization: Bearer <customer token>`

| Service | GET | Show the button |
|---|---|---|
| Food | `/api/v1/food/orders/{orderId}/invoice` | on the food order detail screen |
| Marketplace | `/api/v1/quick-commerce/orders/{orderId}/invoice` | on the order detail screen when `orderType == "quick"` |
| Taxi ride / parcel | `/api/v1/taxi/rides/{rideId}/invoice` | only when `status == "completed"` |

`orderId` accepts the Mongo `_id` or the order number. Guest Marketplace orders pass `?sessionId=...`, the same
as for order detail.

## Response

| Status | Meaning | App shows |
|---|---|---|
| 200 | binary `application/pdf` | open the file |
| 401 | token expired | refresh the token / log in |
| 404 | not this customer's order | "Order not found" |
| 409 | taxi trip not completed | "Invoice is ready after the trip is completed" |
| 500 | could not build it | "Could not create the invoice", with retry |

Errors are JSON (`{ "success": false, "message": "..." }`), never a PDF.

## Code

`pubspec.yaml`: `dio`, `path_provider`, `open_filex` (skip any you already have).

```dart
import 'package:dio/dio.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';

enum InvoiceService { food, marketplace, taxi }

/// [dio] is the app's existing instance, with the base URL and the auth interceptor.
/// If its base URL already ends in /api/v1, drop that prefix from the paths.
Future<void> downloadInvoice(Dio dio, InvoiceService service, String id) async {
  final path = switch (service) {
    InvoiceService.food => '/api/v1/food/orders/$id/invoice',
    InvoiceService.marketplace => '/api/v1/quick-commerce/orders/$id/invoice',
    InvoiceService.taxi => '/api/v1/taxi/rides/$id/invoice',
  };
  final dir = await getTemporaryDirectory();
  final file = '${dir.path}/Invoice-$id.pdf';
  // Throws DioException on a non-2xx status and deletes the partial file.
  await dio.download(path, file);
  await OpenFilex.open(file);
}
```

Button:

```dart
bool busy = false;

Future<void> onInvoiceTap() async {
  if (busy) return;
  setState(() => busy = true);
  try {
    await downloadInvoice(dio, InvoiceService.food, order.id);
  } on DioException catch (e) {
    final message = switch (e.response?.statusCode) {
      404 => 'Order not found',
      409 => 'Invoice is ready after the trip is completed',
      _ => 'Could not download the invoice',
    };
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  } finally {
    if (mounted) setState(() => busy = false);
  }
}
```

## Good to know

- Company name, address, email, phone, logo, GSTIN and FSSAI on the invoice come from
  **Admin → Business setup**. Changing them there needs no app update.
- A field with no data prints as `-` (for example HSN for Marketplace items).
- Amounts are exactly what the order was charged; nothing is recalculated.
- The customer copy never shows commission or payouts.

## Test before release

- [ ] Food order: PDF opens and the total matches the order screen.
- [ ] Marketplace order: same.
- [ ] Completed ride: same. An ongoing ride shows no button.
- [ ] Airplane mode: an error message appears and the button works again.
