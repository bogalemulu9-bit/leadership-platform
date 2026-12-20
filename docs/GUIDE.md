# User guide (Phase 23)

The app has its own user guide: **More → Insights → User guide**. Each page covers one screen: a short description, numbered steps and a phone screenshot of the real system. Pages are grouped by module and can be searched.

## Who sees what
- Only pages for modules the organisation has switched on.
- Only pages for the viewer's role, when a page is limited to roles (for example manager pages for heads, admin pages for the organisation admin).
- Hidden pages are not shown.

## Managing the guide (Super Admin or organisation admin)
Super Admin: **Organisations → (organisation) → User guide**. Organisation admin: **Settings → User guide**.

- Edit any page: module, title, description, steps (one per line), roles.
- Upload or replace the picture (PNG, JPG or WebP, up to 5 MB), or remove it.
- Move pages up or down, hide or delete them, add new pages.
- **Add missing pages** brings in standard pages added in a later version.
- **Reset to standard** replaces the organisation's guide with the standard one.

The standard guide (46 pages) is in backend/src/modules/guide/guide.defaults.ts, and its pictures in backend/assets/guide. An organisation gets its own copy the first time anyone opens the guide, so changes never affect other organisations.

## API
- `GET /api/v1/guide`: pages for the signed-in user.
- `/api/v1/guide/setup/...` (admin) and `/api/v1/platform/banks/:id/guide/...` (Super Admin): get, pages (add, update, delete), order, reset, add-missing, image.
- Pictures: `/guide-images/<file>` (standard) and `/guide-images/u/<org>/<file>` (uploaded).
