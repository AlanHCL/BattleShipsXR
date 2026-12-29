FROM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM rust:1-slim-bookworm AS server
WORKDIR /server
COPY server/ ./
RUN cargo build --release --locked

FROM debian:bookworm-slim
COPY --from=server /server/target/release/battleships-server /usr/local/bin/
COPY --from=web /web/dist /srv/web
ENV STATIC_DIR=/srv/web
USER nobody
EXPOSE 8080
CMD ["battleships-server"]
