#!/bin/sh
# One request per connection, inside the disposable Compose network.
set -eu
read -r method path version
cr=$(printf '\r')
while IFS= read -r header && [ "$header" != "$cr" ]; do :; done
[ "$path" = /api ] || exit 1
case "$method" in
  POST)
    value=$(head -c 36)
    case "$value" in *[!a-zA-Z0-9-]*|'') exit 1;; esac
    psql -h postgres -U postgres -v ON_ERROR_STOP=1 -qtA -c "CREATE TABLE IF NOT EXISTS checks(value text); INSERT INTO checks VALUES ('$value');"
    printf 'HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n'
    ;;
  GET)
    result=$(psql -h postgres -U postgres -qtA -c 'SELECT value FROM checks')
    printf 'HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n%s' "$result"
    ;;
  *) exit 1 ;;
esac
