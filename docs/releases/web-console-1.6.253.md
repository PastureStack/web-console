# Web Console 1.6.253

The shared pager renders its controls explicitly and keeps the page number
in sync with the visible rows. Container, volume, secret and process lists
share panel-aware sizing with service logs, audit logs and API key audit.
Desktop users can still resize columns. Narrow panels use labelled rows.

Deploy through a Server release that pins this archive. Check the loaded JS
and CSS before testing first, next and previous page, the rightmost actions
and the first row below the filter bar. A one-page list can only demonstrate
the disabled navigation state. To roll back, restore the previous Server
image and reload the console. This change needs no database migration.
