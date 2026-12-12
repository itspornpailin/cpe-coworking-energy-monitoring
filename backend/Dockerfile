# API image: the API, create-admin and the goose migration tool.
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
# One compile job at a time: two parallel compiles of the large dependencies ran a 1 GB
# server out of memory and made the build take hours.
ENV GOFLAGS=-p=1
RUN CGO_ENABLED=0 go build -o /out/api ./cmd/api \
 && CGO_ENABLED=0 go build -o /out/create-admin ./cmd/create-admin \
 && CGO_ENABLED=0 GOBIN=/out go install github.com/pressly/goose/v3/cmd/goose@v3.28.0

FROM alpine:3
COPY --from=build /out/ /usr/local/bin/
COPY migrations /migrations
USER nobody
EXPOSE 8080
# Apply any new migrations, then start the API.
CMD ["sh", "-c", "goose -dir /migrations postgres \"$DATABASE_URL\" up && exec api"]
