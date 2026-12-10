# Trinity Connector personal server

Host: `philippe@beaudette.me` (`162.0.213.176`). Apache already serves the other
sites; Trinity Connector uses Gunicorn on loopback port 8082 behind a separate
Apache virtual host. Keep the existing Replit deployment available for rollback.

## Files and runtime

- Releases: `/opt/trinity-connector/releases/<commit>`; active release: `current`.
- Runtime: Python 3.11, dependencies installed with `uv sync --locked --no-dev`.
- Persistent data: `/var/lib/trinity-connector`, owned by `trinity-connector`.
- Link `service_details.json`, `uploads`, and `config/branding_config.json` from
  each release to persistent data. Keep `config.ini` there as well, mode 0600.
- Session secret: `/etc/trinity-connector.env`, root-owned mode 0600. Generate
  once and retain across restarts. Never commit the secret or new credentials.
- Native packages: `tesseract-ocr`, `fonts-dejavu-core`. The app's OCR fallback
  also needs PyMuPDF, which is not in the existing lockfile; ordinary text PDFs
  work with the current dependencies. Confirm scanned PDFs separately if used.
- The single synchronous worker preserves existing file-based save behavior.
  `timeout=120` allows graphics packages to finish.

## Review and cutover

1. Test the staged service over SSH before exposing it through Apache.
2. Preserve the Replit ZIP backup. Compare saved service dates and branding with
   the live deployment; obtain a final copy of live data if it has changed.
3. Approve and merge the migration PR before publishing. Prepare a release from
   the merged commit, preserving the state links and existing session secret.
4. Issue a certificate for `trinity-connector.org` before switching visitors.
   DNS-01 validation through Namecheap can do this without moving the A record.
   After the domain points at Apache, use `certbot reconfigure` to switch the
   certificate to webroot validation at `/var/www/trinity-connector`. Verify a
   dry-run renewal and install a deploy hook that reloads Apache. The initial
   DNS-validated certificate alone does not provide automatic renewal.
5. Install the provided Apache configuration, run `apache2ctl configtest`, then
   reload Apache. Validate HTTPS using `curl --resolve` against the server IP.
6. In Namecheap Advanced DNS, change the apex (`@`) A record from
   `34.111.179.208` to `162.0.213.176`. Preserve MX/TXT records. Inspect `www`,
   CNAMEs and AAAA records before deciding whether any also need changing.
   Point `www` at the server and redirect it to the apex through Apache. Replace
   the existing wildcard redirect to Replit with a redirect to the apex.
7. Verify DNS, HTTPS, calendar, readings, wizard, graphics ZIP, service saves,
   branding and PDF processing on the custom domain. Recheck other hosted apps.
8. Keep Replit running until cached DNS has expired and the new host is stable.
   Stop its deployment only after successful cutover, without deleting the project.

## Backup and rollback

Back up `/var/lib/trinity-connector` and `/etc/trinity-connector.env` regularly,
with restricted permissions. Copy state before each release. For a code rollback,
stop the service, point `current` to the previous release and restart. For a DNS
rollback, restore the original A record while Replit remains running. Preserve
newly saved data before restoring a state backup or moving traffic back.

OBS and ATEM integrations still require network access from the server to the
church equipment; moving hosts does not establish that connectivity.

## Linked hymn planning

The service wizard can connect to `https://liturgylite.beaudette.me` for its existing
hymn suggestions and the signed-in user's current usage history. Choose **Connect
Liturgy Planner**, sign in in the popup, and keep it open. If signing in breaks
the window connection, choose Connect again. **Refresh hymn history** reloads
current plans; **Disconnect** clears the loaded context from this page.

The wizard uses the planner's hymn row editor: position, title and hymnal number,
Add/remove hymn controls, per-row suggestions, rationale/source links and earlier
usage dates. Choose a saved service to load its full hymn list. Existing-service
edits save automatically; new services require **Save new planner service**.
Added/removed rows and multiple hymns at one position are retained in the planner
and graphics export. Other planner fields remain untouched. Typing during a save
is queued without replacing the current rows or losing focus.

A revision conflict or unconfirmed save keeps local choices and requires
refresh/review before retrying. History browsing includes all saved dates; the
last-choice message on each row looks back from the selected service date.
The renderer in `static/hymn-editor.mjs` is an identical copy of the planner's
`app/hymn-editor.js`; keep both copies in sync. Deploy the companion planner
bridge before this wizard. The wizard disables saves if the bridge does not
advertise support for the row editor.

The planner owns authentication, storage and conflict checks. No planner credentials
or complete plans are sent to Trinity Connector. Both windows check the exact
origin and sender, and Trinity retains hymn context only in page memory. The
planner bridge trusts the canonical Trinity HTTPS origin; development previews
must explicitly configure both origins. `PLANNER_ORIGIN` selects the planner
origin on the Trinity side and defaults to the production planner.

Communion hymns have a separate field and exported graphic from Communion motets.
ATEM connection/control entry points are hidden from the calendar's Advanced Tools.
