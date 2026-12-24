# Small image copies (`?w=`) — how it works

Uploaded WebP pictures also get smaller copies: `<UPLOAD_ROOT>/_t400/<same path>` (400px wide) and `_t800/<same path>` (800px wide).

- **Made automatically** on every upload by `src/utils/imageThumbs.js` (called from `uploadCompressedBuffer` in `src/services/localUpload.service.js`). Deleting a picture (`deleteFromCloudinary`) removes its copies too.
- **Old pictures:** `node scripts/generateImageThumbs.js [--dry]` (safe to re-run; only writes new files under `_t400` / `_t800`; run with `nice` on the live server).
- Skipped: pictures already ≤ 440px wide, non-WebP files, copies that would not be smaller, and private document folders (names containing doc / bill / selfie / fssai / kyc / licen / aadhaar / proof / agreement / signature).
- **Served by nginx**, not Node. The config lives only on the server, so it is written down here:

`/etc/nginx/conf.d/buddy-img.conf`
```nginx
map "$arg_w:$uri" $upload_variant {
    default                                   $uri;
    "~^400:/uploads/(?<rest400>.+)$"          /uploads/_t400/$rest400;
    "~^(600|800):/uploads/(?<rest800>.+)$"    /uploads/_t800/$rest800;
}
```
`/etc/nginx/sites-enabled/Buddy-service.conf`
```nginx
location /uploads/ {
    include snippets/sooper-security.conf;
    root /var/www;
    add_header Cache-Control "public, max-age=2592000, immutable";
    try_files $upload_variant $uri =404;     # copy if it exists, else the original
}
```
- Without `?w=` nothing changes (original file). A missing copy falls back to the original, so a page can never get a broken picture.
- File names are random ids and never overwritten, which is why `immutable` is safe.
- **Rollback:** the old config is saved on the server as `/root/backup_nginx_img_20261224.conf`; restore it over the site file, delete `conf.d/buddy-img.conf`, `nginx -t && systemctl reload nginx`.
- The web app's `OptimizedImage` already asks for `?w=400…1600`; Flutter should add `?w=400` / `?w=800` (see `flutter-image-optimization-guide.md`).
