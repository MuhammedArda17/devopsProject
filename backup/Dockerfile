FROM alpine:3.20
RUN apk add --no-cache restic postgresql16-client
COPY backup.sh /backup.sh
RUN chmod +x /backup.sh
ENTRYPOINT ["/backup.sh"]
