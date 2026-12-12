# Web Console 1.6.253

The shared pager renders its controls explicitly and keeps the page number
in sync with the visible rows. Container, volume, secret and process lists
share panel-aware sizing with service logs, audit logs and API key audit.
Host ports, load balancer rules and label values wrap within their panels.
The service links tab and stack preview share an explicit link component.
Desktop users can still resize columns. Narrow panels use labelled rows.

Deploy through a Server release that pins this archive. Check the loaded JS
and CSS before testing first, next and previous page, the rightmost actions
and the first row below the filter bar. A one-page list can only demonstrate
the disabled navigation state. To roll back, restore the previous Server
image and reload the console. This change needs no database migration.

Run `python scripts/check-paged-grids.py` when adding a paged screen. For
browser acceptance, supply `--evidence DIRECTORY --source COMMIT --archive SHA256`
with one JSON receipt per view. The inventory alone cannot pass browser QA.
