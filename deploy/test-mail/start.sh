#!/bin/sh
# Starts a throwaway IMAP server on 127.0.0.1:1143 with two mailboxes, for the email tests.
set -e
id mailtest >/dev/null 2>&1 || useradd -r -M -s /usr/sbin/nologin mailtest
mkdir -p /tmp/blp-dovecot/run /tmp/blp-dovecot/mail
printf 'director@mail.test:{PLAIN}Secret2026\nhana@mail.test:{PLAIN}Secret2026\n' > /tmp/blp-dovecot/users
chown -R mailtest:mailtest /tmp/blp-dovecot/mail
dovecot -c "$(dirname "$0")/dovecot.conf" 2>/dev/null || dovecot -c "$(dirname "$0")/dovecot.conf" reload
sleep 1
echo "IMAP test server on 127.0.0.1:1143"
