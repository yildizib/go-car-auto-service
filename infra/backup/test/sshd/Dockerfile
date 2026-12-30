# Throwaway SSH target used only by scripts/check-offsite.sh; never part of the real stack.
FROM alpine:3.22
RUN apk add --no-cache openssh-server rsync \
  && adduser -D -s /bin/sh backup \
  && sed -i 's/^backup:!/backup:*/' /etc/shadow \
  && ssh-keygen -A \
  && mkdir -p /home/backup/.ssh /dest \
  && chown backup:backup /home/backup/.ssh /dest
# The authorized key arrives as AUTHORIZED_KEY at start; password logins stay off.
CMD ["sh", "-c", "echo \"$AUTHORIZED_KEY\" > /home/backup/.ssh/authorized_keys && chown backup:backup /home/backup/.ssh/authorized_keys && chmod 600 /home/backup/.ssh/authorized_keys && exec /usr/sbin/sshd -D -e -o PasswordAuthentication=no"]
