# Same Postgres major as the database, so pg_dump always matches the server version.
FROM postgres:18-alpine
# age encrypts the off-site copy; rsync and openssh-client reach an SSH target; jq edits the status file; curl posts the alert webhook.
RUN apk add --no-cache age rsync openssh-client tar jq curl
COPY --chmod=0644 ge-status.sh /usr/local/lib/ge-status.sh
COPY --chmod=0755 ge-backup.sh /usr/local/bin/ge-backup
COPY --chmod=0755 ge-watch.sh /usr/local/bin/ge-watch
COPY --chmod=0755 ge-offsite.sh /usr/local/bin/ge-offsite
COPY --chmod=0755 entrypoint.sh /usr/local/bin/ge-backup-entrypoint
ENTRYPOINT ["/usr/local/bin/ge-backup-entrypoint"]
