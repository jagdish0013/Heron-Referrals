FROM golang:1.25-alpine AS builder

ARG MINIO_VERSION=RELEASE.2025-10-15T17-29-55Z
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOMAXPROCS=2 go install -p 2 github.com/minio/minio@${MINIO_VERSION}

FROM alpine:3.23

COPY --from=builder /go/bin/minio /usr/local/bin/minio

EXPOSE 9000 9001
ENTRYPOINT ["minio"]
