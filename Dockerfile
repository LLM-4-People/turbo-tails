# Release exporters use rewrite-timestamp=true to normalize artifact mtimes.
ARG SOURCE_DATE_EPOCH=0

# Compile once on the build host. Both release files are architecture independent.
FROM --platform=$BUILDPLATFORM node:24.24.0-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7 AS toolchain
# CI verifies against one prebuilt browser and media toolchain.
FROM toolchain AS ci-toolchain
COPY --chmod=755 scripts/ci-toolchain.sh /usr/local/bin/ci-toolchain.sh
RUN ci-toolchain.sh /opt/ci-toolchain
ENV CHROME_BIN=/opt/ci-toolchain/chromium

FROM toolchain AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.js ./
COPY scripts/ scripts/
COPY public/ public/
RUN --network=none npm run build

# Distroless supplies the Node entrypoint. No shell or npm is required.
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe AS runtime
USER 65532:65532
ENV NODE_ENV=production PORT=3000
EXPOSE ${PORT}
# Probe the game itself. For native TLS, match the served certificate to the
# mounted one even when its public name differs from the loopback address.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --start-interval=1s \
    CMD ["/nodejs/bin/node", "-e", "\
      const {HOST,PORT,TLS_CERT}=process.env; \
      const host=HOST==='::'?'::1':!HOST||HOST==='0.0.0.0'?'127.0.0.1':HOST; \
      const ca=TLS_CERT&&require('node:fs').readFileSync(TLS_CERT); \
      const tls=ca&&{ca,allowPartialTrustChain:true,checkServerIdentity:(_,cert)=>\
        cert.raw.equals(new (require('node:crypto').X509Certificate)(ca).raw)?undefined:Error('Unexpected certificate')}; \
      require(ca?'node:https':'node:http').request({host,port:PORT,path:'/main.js',method:'HEAD',...tls},\
        r=>process.exit(r.statusCode===200?0:1)).end()"]
CMD ["/app/server.mjs"]

# CI packages its tested files without running the compiler a second time.
FROM runtime AS verified
COPY --chmod=a=rX dist/server.mjs dist/client.bin /app/

FROM runtime AS production
COPY --from=build --chmod=a=rX /app/dist/server.mjs /app/dist/client.bin /app/
