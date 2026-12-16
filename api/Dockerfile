FROM golang:1.26-alpine AS development

WORKDIR /app
RUN go install github.com/air-verse/air@v1.61.7
COPY go.mod go.sum ./
RUN go mod download
COPY . .
EXPOSE 8080
CMD ["air", "-c", ".air.toml"]

FROM golang:1.26-alpine AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /api ./cmd/server

FROM alpine:3.21 AS production
RUN apk add --no-cache ca-certificates && adduser -D -H appuser
COPY --from=builder /api /usr/local/bin/api
USER appuser
EXPOSE 8080
CMD ["api"]

