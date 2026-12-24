# Hackathon prover image. The proving key is fetched at start and is not copied in.
# Pin the base image by digest. This digest is the linux/amd64 node:22-bookworm-slim image.
FROM node:22-bookworm-slim@sha256:3f85f6ebae3420802287ac84c5d8f12390b5b594d1348c23940151ea59a2e3e6

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl unzip \
  && rm -rf /var/lib/apt/lists/*

ARG RAPIDSNARK_URL=https://github.com/iden3/rapidsnark/releases/download/v0.1.0/rapidsnark-linux-x86_64-v0.1.0.zip
ARG RAPIDSNARK_SHA256=b0a57c58a0d6ec39f2d5f1930411a56ca21d2d49030ce0216c70e14a5a33f392

RUN curl -fsSL -o /tmp/rapidsnark.zip "$RAPIDSNARK_URL" \
  && echo "$RAPIDSNARK_SHA256  /tmp/rapidsnark.zip" | sha256sum -c - \
  && unzip -q /tmp/rapidsnark.zip -d /opt \
  && rm /tmp/rapidsnark.zip \
  && chmod +x /opt/rapidsnark-linux-x86_64-v0.1.0/bin/prover

WORKDIR /app
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev
COPY server/prover.mjs server/prover.mjs
COPY server/seal.mjs server/seal.mjs
COPY scripts/generate_circom_claim_input.mjs scripts/generate_circom_claim_input.mjs
COPY scripts/fetch_proving_files.mjs scripts/fetch_proving_files.mjs
COPY web/claim.html web/claim.html
COPY web/claim.js web/claim.js
COPY web/claim-config.json web/claim-config.json
COPY web/allowed-measurements.json web/allowed-measurements.json
COPY scripts/fetch_dcap_qvl.mjs scripts/fetch_dcap_qvl.mjs
RUN node scripts/fetch_dcap_qvl.mjs /app/web/vendor
COPY docker/entrypoint.sh docker/entrypoint.sh
RUN chmod +x docker/entrypoint.sh

ENV RAPIDSNARK_BIN=/opt/rapidsnark-linux-x86_64-v0.1.0/bin/prover
ENV NODE_PATH=/app/server/node_modules
ENV PORT=8787
ENV TEMP_ROOT=/dev/shm/postseal-prover
ENV NODE_OPTIONS=--max-old-space-size=4096
ENV POSTSEAL_BUILD=production
ENV ATTESTATION_MODE=tdx
ENV REGISTRY_KIND=google
ENV GOOGLE_JWKS_URL=https://www.googleapis.com/oauth2/v3/certs
ENV PAYOUT_ROUTE=confidential-intents
EXPOSE 8787
ENTRYPOINT ["docker/entrypoint.sh"]
