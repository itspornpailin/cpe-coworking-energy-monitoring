# API image: the API, create-admin and the goose migration tool.
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
# One compile job at a time: two parallel compiles of the large dependencies ran a 1 GB
# server out of memory and made the build take hours.
ENV GOFLAGS=-p=1
# goose with the PostgreSQL driver only, built before the code so a code change reuses it.
RUN CGO_ENABLED=0 GOBIN=/out go install \
 -tags="no_clickhouse no_libsql no_mssql no_mysql no_sqlite3 no_vertica no_ydb" \
 github.com/pressly/goose/v3/cmd/goose@v3.28.0
COPY . .
RUN CGO_ENABLED=0 go build -o /out/api ./cmd/api \
 && CGO_ENABLED=0 go build -o /out/create-admin ./cmd/create-admin

FROM alpine:3
COPY --from=build /out/ /usr/local/bin/
COPY migrations /migrations
USER nobody
EXPOSE 8080
# Apply any new migrations, then start the API.
CMD ["sh", "-c", "goose -dir /migrations postgres \"$DATABASE_URL\" up && exec api"]
