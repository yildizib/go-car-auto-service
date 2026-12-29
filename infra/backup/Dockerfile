# Same Postgres major as the database, so pg_dump always matches the server version.
FROM postgres:18-alpine
COPY --chmod=0755 ge-backup.sh /usr/local/bin/ge-backup
COPY --chmod=0755 entrypoint.sh /usr/local/bin/ge-backup-entrypoint
ENTRYPOINT ["/usr/local/bin/ge-backup-entrypoint"]
